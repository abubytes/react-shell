/* Decoded pictures, cached. PNG through cairo, SVG through librsvg and everything else through
 * gdk-pixbuf, both loaded when first needed, if they are installed. */
#ifndef REACT_SHELL_IMAGES_H
#define REACT_SHELL_IMAGES_H

#include <cairo.h>
#include <stdbool.h>
#include <stddef.h>

/* Natural size. False if there is no such picture. */
bool images_size(const char *path, int *w, int *h);

/* The picture, w by h pixels, or NULL. Belongs to the cache: valid until the next call. */
cairo_surface_t *images_get(const char *path, int w, int h);

/* A name for a picture in memory. False if it can't be read. */
bool images_add(const char *name, const void *data, size_t len);

/* Takes `surface` (ARGB32) as a picture that stays until images_remove. */
bool images_add_surface(const char *name, cairo_surface_t *surface);
void images_remove(const char *name);
bool images_save_png(const char *name, const char *path);

void images_clear(void);

#endif
