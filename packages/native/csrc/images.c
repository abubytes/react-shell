#define _GNU_SOURCE
#include "images.h"

#include <dlfcn.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

#define MAX_SIDE 8192
#define MAX_FILE (64 << 20)
#define CACHE_BYTES (48u << 20)
#define MAX_IMAGES 256
#define SIZES 4 /* kept of each picture */

/* ======================================================================== */
/* Libraries                                                                */
/* ======================================================================== */

typedef struct {
  double x, y, width, height;
} rsvg_rect; /* RsvgRectangle */

static struct {
  bool tried, ok;
  void *(*new_from_data)(const uint8_t *, size_t, void **);
  int (*render)(void *, cairo_t *, const rsvg_rect *, void **);
  int (*intrinsic_px)(void *, double *, double *); /* since 2.52 */
  void (*intrinsic)(void *, int *, double[2], int *, double[2], int *, rsvg_rect *);
} rsvg;

static struct {
  bool tried, ok;
  void *(*loader_new)(void);
  int (*loader_write)(void *, const uint8_t *, size_t, void **);
  int (*loader_close)(void *, void **);
  void *(*loader_pixbuf)(void *);
  void *(*apply_orientation)(void *);
  int (*width)(const void *);
  int (*height)(const void *);
  int (*stride)(const void *);
  int (*channels)(const void *);
  const uint8_t *(*pixels)(const void *);
} pixbuf;

/* From GLib, which Pango already brings along. */
extern void g_object_unref(void *);
extern void g_clear_error(void **);

static bool symbol(void *lib, const char *name, void *out) {
  *(void **)out = dlsym(lib, name);
  return *(void **)out != NULL;
}

static bool load_rsvg(void) {
  if (rsvg.tried) return rsvg.ok;
  rsvg.tried = true;
  void *lib = dlopen("librsvg-2.so.2", RTLD_NOW | RTLD_LOCAL);
  if (!lib) return false;
  symbol(lib, "rsvg_handle_get_intrinsic_size_in_pixels", &rsvg.intrinsic_px);
  symbol(lib, "rsvg_handle_get_intrinsic_dimensions", &rsvg.intrinsic);
  return rsvg.ok = symbol(lib, "rsvg_handle_new_from_data", &rsvg.new_from_data) &&
                   symbol(lib, "rsvg_handle_render_document", &rsvg.render);
}

static bool load_pixbuf(void) {
  if (pixbuf.tried) return pixbuf.ok;
  pixbuf.tried = true;
  void *lib = dlopen("libgdk_pixbuf-2.0.so.0", RTLD_NOW | RTLD_LOCAL);
  if (!lib) return false;
  return pixbuf.ok = symbol(lib, "gdk_pixbuf_loader_new", &pixbuf.loader_new) &&
                     symbol(lib, "gdk_pixbuf_loader_write", &pixbuf.loader_write) &&
                     symbol(lib, "gdk_pixbuf_loader_close", &pixbuf.loader_close) &&
                     symbol(lib, "gdk_pixbuf_loader_get_pixbuf", &pixbuf.loader_pixbuf) &&
                     symbol(lib, "gdk_pixbuf_apply_embedded_orientation", &pixbuf.apply_orientation) &&
                     symbol(lib, "gdk_pixbuf_get_width", &pixbuf.width) &&
                     symbol(lib, "gdk_pixbuf_get_height", &pixbuf.height) &&
                     symbol(lib, "gdk_pixbuf_get_rowstride", &pixbuf.stride) &&
                     symbol(lib, "gdk_pixbuf_get_n_channels", &pixbuf.channels) &&
                     symbol(lib, "gdk_pixbuf_get_pixels", &pixbuf.pixels);
}

/* ======================================================================== */
/* Decoding                                                                 */
/* ======================================================================== */

typedef struct {
  int w, h;
  cairo_surface_t *surface;
  uint64_t used;
} scaled;

typedef struct {
  char *name;
  struct timespec mtime; /* of the file; 0 for one in memory, or missing */
  bool in_memory;
  bool pinned; /* added as pixels (a screen capture): never evicted, removed by its owner */
  cairo_surface_t *full; /* a bitmap at its natural size */
  void *svg;
  int w, h; /* 0: no such picture */
  scaled sizes[SIZES];
  uint64_t used;
} image;

static image g_images[MAX_IMAGES];
static uint64_t g_tick;

static size_t surface_bytes(cairo_surface_t *s) {
  return s ? (size_t)cairo_image_surface_get_stride(s) * (size_t)cairo_image_surface_get_height(s) : 0;
}

static void drop_contents(image *img) {
  if (img->full) cairo_surface_destroy(img->full);
  if (img->svg) g_object_unref(img->svg);
  for (int i = 0; i < SIZES; i++)
    if (img->sizes[i].surface) cairo_surface_destroy(img->sizes[i].surface);
  memset(img->sizes, 0, sizeof img->sizes);
  img->full = NULL;
  img->svg = NULL;
  img->w = img->h = 0;
}

static void drop(image *img) {
  drop_contents(img);
  free(img->name);
  memset(img, 0, sizeof *img);
}

typedef struct {
  const uint8_t *data;
  size_t left;
} reader;

static cairo_status_t read_png(void *closure, unsigned char *out, unsigned int len) {
  reader *r = closure;
  if (r->left < len) return CAIRO_STATUS_READ_ERROR;
  memcpy(out, r->data, len);
  r->data += len;
  r->left -= len;
  return CAIRO_STATUS_SUCCESS;
}

static uint32_t be32(const uint8_t *p) {
  return (uint32_t)p[0] << 24 | (uint32_t)p[1] << 16 | (uint32_t)p[2] << 8 | p[3];
}

static bool decode_png(image *img, const uint8_t *data, size_t len) {
  /* Check the size before anything is allocated for it. */
  if (len < 24 || be32(data + 16) > MAX_SIDE || be32(data + 20) > MAX_SIDE) return false;
  reader r = {data, len};
  cairo_surface_t *s = cairo_image_surface_create_from_png_stream(read_png, &r);
  if (cairo_surface_status(s) != CAIRO_STATUS_SUCCESS) {
    cairo_surface_destroy(s);
    return false;
  }
  img->full = s;
  img->w = cairo_image_surface_get_width(s);
  img->h = cairo_image_surface_get_height(s);
  return true;
}

static bool decode_svg(image *img, const uint8_t *data, size_t len) {
  if (!load_rsvg()) return false;
  void *error = NULL;
  void *handle = rsvg.new_from_data(data, len, &error);
  g_clear_error(&error);
  if (!handle) return false;
  double w = 0, h = 0;
  bool sized = rsvg.intrinsic_px && rsvg.intrinsic_px(handle, &w, &h) && w > 0 && h > 0;
  if (!sized && rsvg.intrinsic) {
    int has_w, has_h, has_box = 0;
    double lengths[2][2];
    rsvg_rect box = {0};
    rsvg.intrinsic(handle, &has_w, lengths[0], &has_h, lengths[1], &has_box, &box);
    if (has_box) w = box.width, h = box.height;
  }
  if (!(w > 0) || !(h > 0)) w = h = 100;
  img->svg = handle;
  img->w = (int)fmax(1, fmin(MAX_SIDE, ceil(w)));
  img->h = (int)fmax(1, fmin(MAX_SIDE, ceil(h)));
  return true;
}

static bool decode_pixbuf(image *img, const uint8_t *data, size_t len) {
  if (!load_pixbuf()) return false;
  void *error = NULL, *loader = pixbuf.loader_new();
  bool ok = pixbuf.loader_write(loader, data, len, &error);
  g_clear_error(&error);
  ok = pixbuf.loader_close(loader, &error) && ok;
  g_clear_error(&error);
  void *raw = ok ? pixbuf.loader_pixbuf(loader) : NULL;
  void *pb = raw ? pixbuf.apply_orientation(raw) : NULL;
  cairo_surface_t *s = NULL;
  if (pb) {
    int w = pixbuf.width(pb), h = pixbuf.height(pb), stride = pixbuf.stride(pb);
    int channels = pixbuf.channels(pb);
    const uint8_t *from = pixbuf.pixels(pb);
    if (w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE)
      s = cairo_image_surface_create(CAIRO_FORMAT_ARGB32, w, h);
    if (s && cairo_surface_status(s) == CAIRO_STATUS_SUCCESS) {
      uint8_t *to = cairo_image_surface_get_data(s);
      int to_stride = cairo_image_surface_get_stride(s);
      for (int y = 0; y < h; y++) {
        uint32_t *out = (uint32_t *)(void *)(to + (size_t)y * (size_t)to_stride);
        const uint8_t *in = from + (size_t)y * (size_t)stride;
        for (int x = 0; x < w; x++, in += channels) {
          uint32_t a = channels == 4 ? in[3] : 255;
          uint32_t r = (in[0] * a + 127) / 255, g = (in[1] * a + 127) / 255, b = (in[2] * a + 127) / 255;
          out[x] = a << 24 | r << 16 | g << 8 | b;
        }
      }
      cairo_surface_mark_dirty(s);
      img->full = s;
      img->w = w;
      img->h = h;
    } else if (s) {
      cairo_surface_destroy(s);
      s = NULL;
    }
    g_object_unref(pb);
  }
  g_object_unref(loader);
  return s != NULL;
}

static bool decode(image *img, const uint8_t *data, size_t len) {
  if (len >= 8 && !memcmp(data, "\x89PNG\r\n\x1a\n", 8)) return decode_png(img, data, len);
  bool gzip = len > 2 && data[0] == 0x1f && data[1] == 0x8b;
  size_t look = len < 4096 ? len : 4096;
  if (gzip || memmem(data, look, "<svg", 4) || memmem(data, look, "<!DOCTYPE svg", 13))
    return decode_svg(img, data, len);
  return decode_pixbuf(img, data, len);
}

static void load_file(image *img) {
  FILE *f = fopen(img->name, "rb");
  struct stat st;
  uint8_t *data = NULL;
  if (f && !fstat(fileno(f), &st) && S_ISREG(st.st_mode) && st.st_size > 0 && st.st_size <= MAX_FILE) {
    size_t len = (size_t)st.st_size;
    data = malloc(len);
    if (data && fread(data, 1, len, f) == len) decode(img, data, len);
  }
  free(data);
  if (f) fclose(f);
}

/* ======================================================================== */
/* Cache                                                                    */
/* ======================================================================== */

static image *find(const char *name) {
  for (int i = 0; i < MAX_IMAGES; i++)
    if (g_images[i].name && !strcmp(g_images[i].name, name)) return &g_images[i];
  return NULL;
}

/* A free slot, taken from whatever has gone unused the longest if need be. */
static image *add(const char *name) {
  image *victim = NULL;
  for (int i = 0; i < MAX_IMAGES; i++) {
    image *img = &g_images[i];
    if (!img->name) {
      victim = img;
      break;
    }
    if (img->pinned) continue;
    if (!victim || img->used < victim->used) victim = img;
  }
  if (!victim) return NULL;
  if (victim->name) drop(victim);
  victim->name = strdup(name);
  return victim->name ? victim : NULL;
}

/* Keeps the cache within bounds. Pictures in memory can't be loaded again, but giving one up only
 * means that its owner has to add it again. */
static void trim(const image *keep) {
  for (;;) {
    size_t total = 0;
    image *oldest = NULL;
    for (int i = 0; i < MAX_IMAGES; i++) {
      image *img = &g_images[i];
      if (!img->name) continue;
      total += surface_bytes(img->full);
      for (int j = 0; j < SIZES; j++) total += surface_bytes(img->sizes[j].surface);
      if (img->pinned) continue; /* neither counted nor evicted */
      if (img != keep && (!oldest || img->used < oldest->used)) oldest = img;
    }
    if (total <= CACHE_BYTES || !oldest) return;
    drop(oldest);
  }
}

static image *get(const char *name) {
  image *img = find(name);
  if (img && img->in_memory) {
    img->used = ++g_tick;
    return img;
  }
  struct stat st;
  struct timespec mtime = {0};
  if (!stat(name, &st)) mtime = st.st_mtim;
  if (img && (img->mtime.tv_sec != mtime.tv_sec || img->mtime.tv_nsec != mtime.tv_nsec)) {
    drop(img); /* the file changed */
    img = NULL;
  }
  if (!img) {
    if (!(img = add(name))) return NULL;
    img->mtime = mtime;
    load_file(img);
  }
  img->used = ++g_tick;
  return img;
}

bool images_add(const char *name, const void *data, size_t len) {
  image *img = find(name);
  if (img && img->in_memory) return img->w > 0;
  if (img) drop(img); /* was looked for before it was added */
  if (!(img = add(name))) return false;
  img->in_memory = true;
  img->used = ++g_tick;
  if (len <= MAX_FILE) decode(img, data, len);
  trim(img);
  return img->w > 0;
}

bool images_size(const char *path, int *w, int *h) {
  image *img = get(path);
  if (!img || img->w <= 0) return false;
  trim(img);
  *w = img->w;
  *h = img->h;
  return true;
}

cairo_surface_t *images_get(const char *path, int w, int h) {
  image *img = get(path);
  if (!img || img->w <= 0 || w < 1 || h < 1 || w > MAX_SIDE || h > MAX_SIDE) return NULL;
  if (img->full && img->w == w && img->h == h) return img->full;
  scaled *slot = &img->sizes[0];
  for (int i = 0; i < SIZES; i++) {
    scaled *s = &img->sizes[i];
    if (s->surface && s->w == w && s->h == h) {
      s->used = ++g_tick;
      return s->surface;
    }
    if (s->used < slot->used) slot = s;
  }

  cairo_surface_t *out = cairo_image_surface_create(CAIRO_FORMAT_ARGB32, w, h);
  cairo_t *cr = cairo_create(out);
  if (img->svg) {
    void *error = NULL;
    rsvg_rect viewport = {0, 0, w, h};
    rsvg.render(img->svg, cr, &viewport, &error);
    g_clear_error(&error);
  } else {
    cairo_scale(cr, (double)w / img->w, (double)h / img->h);
    cairo_set_source_surface(cr, img->full, 0, 0);
    cairo_pattern_set_filter(cairo_get_source(cr), CAIRO_FILTER_BEST);
    cairo_pattern_set_extend(cairo_get_source(cr), CAIRO_EXTEND_PAD); /* no soft edges */
    cairo_paint(cr);
  }
  cairo_status_t status = cairo_status(cr);
  cairo_destroy(cr);
  if (status != CAIRO_STATUS_SUCCESS) {
    cairo_surface_destroy(out);
    return NULL;
  }
  if (slot->surface) cairo_surface_destroy(slot->surface);
  *slot = (scaled){.w = w, .h = h, .surface = out, .used = ++g_tick};
  trim(img);
  return out;
}

void images_clear(void) {
  for (int i = 0; i < MAX_IMAGES; i++)
    if (g_images[i].name && !g_images[i].pinned) drop(&g_images[i]);
}

bool images_add_surface(const char *name, cairo_surface_t *surface) {
  image *img = find(name);
  if (img) drop(img);
  if (!(img = add(name))) {
    cairo_surface_destroy(surface);
    return false;
  }
  img->in_memory = true;
  img->pinned = true;
  img->used = ++g_tick;
  img->full = surface;
  img->w = cairo_image_surface_get_width(surface);
  img->h = cairo_image_surface_get_height(surface);
  return true;
}

void images_remove(const char *name) {
  image *img = find(name);
  if (img) drop(img);
}

bool images_save_png(const char *name, const char *path) {
  image *img = get(name);
  if (!img || !img->full) return false;
  return cairo_surface_write_to_png(img->full, path) == CAIRO_STATUS_SUCCESS;
}
