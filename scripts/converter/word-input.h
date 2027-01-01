#pragma once
#include <stdint.h>
#include <stdlib.h>

enum { LIMIT = 20 * 1024 * 1024, UNSUPPORTED = 43, TOO_LARGE = 44 };
typedef const unsigned char *Bytes;
void inspectPackage(Bytes source, size_t size);

// MS-CFB and ZIP integers are little-endian and need not be aligned.
static unsigned short u16(Bytes p) { return p[0] | p[1] << 8; }
static uint32_t u32(Bytes p) { return u16(p) | (uint32_t)u16(p + 2) << 16; }

static void *allocate(size_t count, size_t width) {
    void *p = calloc(count, width);
    if (!p) exit(1);
    return p;
}
