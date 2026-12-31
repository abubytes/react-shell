// hctime.so: freeze the wall clock for one process tree (LD_PRELOAD).
// HC_EPOCH=<unix seconds> -> CLOCK_REALTIME*, gettimeofday and time() return
// that instant forever; every other clock is the real one (raw syscall, so no
// dlsym/malloc at load: libfaketime deadlocks Quickshell at startup).
#define _GNU_SOURCE
#include <stdlib.h>
#include <sys/syscall.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

static long long epoch = -1;
static long long get_epoch(void) {
    if (epoch == -1) {
        const char *e = getenv("HC_EPOCH");
        epoch = e ? atoll(e) : -2;
    }
    return epoch;
}
static int is_real(clockid_t c) {
    return c == CLOCK_REALTIME || c == CLOCK_REALTIME_COARSE || c == CLOCK_TAI || c == CLOCK_REALTIME_ALARM;
}
int clock_gettime(clockid_t c, struct timespec *ts) {
    long long e = get_epoch();
    if (e >= 0 && is_real(c)) { ts->tv_sec = e; ts->tv_nsec = 0; return 0; }
    return syscall(SYS_clock_gettime, c, ts);
}
int __clock_gettime(clockid_t c, struct timespec *ts) { return clock_gettime(c, ts); }
int gettimeofday(struct timeval *tv, void *tz) {
    long long e = get_epoch();
    if (e < 0) return syscall(SYS_gettimeofday, tv, tz);
    if (tv) { tv->tv_sec = e; tv->tv_usec = 0; }
    return 0;
}
time_t time(time_t *t) {
    long long e = get_epoch();
    time_t r;
    if (e >= 0) r = (time_t)e;
    else { struct timespec ts; syscall(SYS_clock_gettime, CLOCK_REALTIME, &ts); r = ts.tv_sec; }
    if (t) *t = r;
    return r;
}
int timespec_get(struct timespec *ts, int base) {
    if (base != TIME_UTC) return 0;
    clock_gettime(CLOCK_REALTIME, ts);
    return base;
}
