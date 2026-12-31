// This entry point runs only after launch.c applies the conversion policy.
#include <fcntl.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

enum { LIMIT = 20 * 1024 * 1024, UNSUPPORTED = 43 };
typedef const unsigned char *Bytes;
extern int convertWord(const char *format);

// MS-CFB 2.1–2.7. All integers are little-endian and need not be aligned.
#define END (UINT32_MAX - 1)
static unsigned short u16(Bytes p) { return p[0] | p[1] << 8; }
static uint32_t u32(Bytes p) { return u16(p) | (uint32_t)u16(p + 2) << 16; }

static void *allocate(size_t count, size_t width) {
    void *p = calloc(count, width);
    if (!p) exit(1);
    return p;
}

typedef struct {
    Bytes data;
    unsigned char *fat, *used;
    unsigned count, width;
} Sectors;

static Bytes claim(Sectors s, unsigned id) {
    if (id >= s.count || s.used[id]) exit(1);
    s.used[id] = 1;
    return s.data + id * s.width;
}

// Claim each sector once across all streams. Only the v3 directory lacks a count.
static unsigned chain(Sectors s, unsigned id, unsigned count, unsigned char *copy) {
    unsigned n = 0;
    while (id != END) {
        if (n >= count) exit(1);
        Bytes part = claim(s, id);
        if (copy) memcpy(copy + n * s.width, part, s.width);
        id = u32(s.fat + id * 4);
        n++;
    }
    if (count != UINT32_MAX && n != count) exit(1);
    return n * s.width;
}

static void allocationTable(Bytes h, Sectors s) {
    unsigned fatCount = u32(h + 44), next = u32(h + 68), difCount = u32(h + 72);
    unsigned slots = s.width / 4 - 1;
    if (fatCount != (s.count * 4 + s.width - 1) / s.width ||
        difCount != (fatCount > 109 ? (fatCount - 109 + slots - 1) / slots : 0)) exit(1);
    Bytes list = h + 76;
    unsigned index = 0;
    for (unsigned i = 0; i <= difCount; i++) {
        if (i) {
            list = claim(s, next);
            s.used[next] = 4;
            next = u32(list + slots * 4);
        }
        for (unsigned j = 0; j < (i ? slots : 109); j++) {
            unsigned id = u32(list + j * 4);
            if (index < fatCount) {
                memcpy(s.fat + index++ * s.width, claim(s, id), s.width);
                s.used[id] = 3;
            } else if (id != UINT32_MAX) exit(1);
        }
    }
    if (next != END) exit(1);
    for (unsigned i = s.count; i < fatCount * (s.width / 4); i++)
        if (u32(s.fat + i * 4) != UINT32_MAX) exit(1);
    for (unsigned i = 0; i < s.count; i++)
        if (s.used[i] && u32(s.fat + i * 4) != 0u - s.used[i]) exit(1);
}

static void nameOf(Bytes entry, char name[32]) {
    unsigned length = u16(entry + 64);
    if (length < 4 || length > 64 || length % 2 || u16(entry + length - 2)) exit(1);
    unsigned n = length / 2 - 1;
    for (unsigned i = 0; i < n; i++) {
        unsigned c = u16(entry + i * 2);
        if (c <= 127 && strchr("/\\:!", c)) exit(UNSUPPORTED);
        // Special stream names are ASCII. Do not reinterpret other UTF-16 characters.
        name[i] = c > 127 ? '?' : c >= 'A' && c <= 'Z' ? c + 32 : c;
    }
    name[n] = 0;
    if (!strcmp(name, ".") || !strcmp(name, "..") || !strcmp(name, "macros") ||
        !strcmp(name, "vba") || !strcmp(name, "_vba_project") ||
        !strcmp(name, "\006dataspaces") || !strcmp(name, "\tdrmcontent") ||
        !strcmp(name, "encryptedpackage") || !strcmp(name, "encryptioninfo")) exit(UNSUPPORTED);
}

static unsigned streamSize(Bytes entry, unsigned sectorWidth) {
    unsigned size = u32(entry + 120);
    // MS-CFB 2.6.3: v3 (512-byte sectors) can leave the high DWORD uninitialized.
    if ((sectorWidth == 4096 && u32(entry + 124)) || size > LIMIT) exit(1);
    return size;
}

typedef struct { unsigned char *data; unsigned size; } Stream;

// MS-DOC 2.5.1–2.5.2. Follow the selected table and require a bounded CLX piece table.
static void document(Stream word, Stream tables[2]) {
    Bytes fib = word.data;
    if (!fib) exit(UNSUPPORTED);
    if (word.size < 32) exit(1);
    if (u16(fib) != 0xa5ec) exit(UNSUPPORTED);
    unsigned flags = u16(fib + 10);
    // fObfuscated only qualifies fEncrypted. Refuse encryption and write passwords.
    if (flags & (0x100 | 0x800)) exit(UNSUPPORTED);
    Stream table = tables[(flags >> 9) & 1];
    if (word.size < 154 || u16(fib + 32) != 14 || u16(fib + 62) != 22 ||
        u32(fib + 64) > word.size) exit(1);
    unsigned pairs = u16(fib + 152), end = 154 + pairs * 8;
    if (pairs < 93 || end + 2 > word.size) exit(1);
    unsigned extra = u16(fib + end);
    if (end + 2 + extra * 2 > word.size) exit(1);
    unsigned version = extra ? u16(fib + end + 2) : u16(fib + 2);
    if (!((version == 0xc1 && pairs == 93) || (version == 0xd9 && pairs == 108) ||
          (version == 0x101 && pairs == 136) || (version == 0x10c && pairs == 164) ||
          (version == 0x112 && pairs == 183))) exit(1);
    unsigned offset = u32(fib + 418), length = u32(fib + 422);
    if (offset > table.size || length > table.size - offset || length < 5) exit(1);
    Bytes clx = table.data + offset;
    while (length >= 3 && *clx == 1) {
        unsigned skip = 3 + u16(clx + 1);
        if (skip > length) exit(1);
        clx += skip;
        length -= skip;
    }
    if (length < 21 || *clx != 2 || u32(clx + 1) != length - 5 ||
        (length - 9) % 12 || u32(clx + 5)) exit(1);
    // MS-DOC 2.4.1. One more character position than piece descriptors.
    unsigned pieces = (length - 9) / 12;
    Bytes cp = clx + 5, pcd = cp + (pieces + 1) * 4;
    for (unsigned i = 0; i < pieces; i++, cp += 4, pcd += 8) {
        unsigned start = u32(cp), endCp = u32(cp + 4), fc = u32(pcd + 2);
        unsigned compressed = (fc >> 30) & 1, position = (fc & 0x3fffffff) >> compressed;
        if (endCp <= start || position > word.size ||
            endCp - start > (word.size - position) / (compressed ? 1 : 2)) exit(1);
    }
    // MS-DOC 2.8.35: skip the reserved field at byte 88. Subdocuments add one final CP.
    uint64_t others = (uint64_t)u32(fib + 80) + u32(fib + 84) + u32(fib + 92) +
                      u32(fib + 96) + u32(fib + 100) + u32(fib + 104);
    if (u32(cp) != u32(fib + 76) + others + (others != 0)) exit(1);
}

static void checkUnused(Sectors s) {
    for (unsigned i = 0; i < s.count; i++)
        if (!s.used[i] && u32(s.fat + i * 4) != UINT32_MAX) exit(1);
}

static void directory(Bytes root, unsigned count, Sectors regular, Sectors mini) {
    Stream word = {0}, tables[2] = {0};
    unsigned *queue = allocate(count, sizeof(unsigned));
    unsigned char *level = allocate(count, 1);
    unsigned tail = 1;
    level[0] = 1;
    // Iterate rather than recurse. Every live entry must have exactly one parent.
    for (unsigned head = 0; head < tail; head++) {
        unsigned id = queue[head];
        Bytes entry = root + 128 * id;
        unsigned kind = entry[66], size = streamSize(entry, regular.width);
        char name[32];
        nameOf(entry, name);
        if (!id) {
            if (kind != 5 || strcmp(name, "root entry")) exit(1);
        } else if (kind == 2) {
            Stream *target = NULL;
            if (level[id] == 2) {
                if (!strcmp(name, "worddocument")) target = &word;
                if (!strcmp(name, "0table")) target = &tables[0];
                if (!strcmp(name, "1table")) target = &tables[1];
            }
            Sectors s = size < 4096 ? mini : regular;
            unsigned blocks = (size + s.width - 1) / s.width;
            if (target) {
                if (target->data || blocks > s.count) exit(1);
                // Distinguish a present but empty unused table from a missing stream.
                *target = (Stream){ allocate(blocks ? blocks * s.width : 1, 1), size };
            }
            chain(s, u32(entry + 116), blocks, target ? target->data : NULL);
        } else if (kind != 1 || size || u32(entry + 116)) exit(1);
        for (unsigned offset = 68; offset <= 76; offset += 4) {
            unsigned child = u32(entry + offset);
            if (child == UINT32_MAX) continue;
            if (child >= count || level[child] || (!id && offset != 76) ||
                (kind == 2 && offset == 76)) exit(1);
            level[child] = offset != 76 ? level[id] : id ? 3 : 2;
            queue[tail++] = child;
        }
    }
    for (unsigned i = 0; i < count; i++)
        if (root[128 * i + 66] && !level[i]) exit(1);
    checkUnused(regular);
    checkUnused(mini);
    document(word, tables);
    free(word.data);
    free(tables[0].data);
    free(tables[1].data);
    free(level);
    free(queue);
}

static void inspect(Bytes h, size_t size) {
    if (size < 8 || memcmp(h, "\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", 8)) exit(UNSUPPORTED);
    if (size < 512 || u16(h + 28) != 0xfffe || u16(h + 32) != 6 || u32(h + 56) != 4096) exit(1);
    if (memcmp(h + 8, (unsigned char[16]){0}, 16) ||
        memcmp(h + 34, (unsigned char[6]){0}, 6)) exit(1);
    unsigned version = u16(h + 26), shift = u16(h + 30), dirs = u32(h + 40);
    if (!((version == 3 && shift == 9 && !dirs) || (version == 4 && shift == 12 && dirs))) exit(1);
    unsigned width = 1u << shift;
    if (size % width || size <= width) exit(1);
    unsigned count = size / width - 1;
    if (dirs > count || u32(h + 64) > count) exit(1);
    Sectors regular = { h + width, allocate(count, width), allocate(count, 1), count, width };
    allocationTable(h, regular);
    unsigned char *root = allocate(count, width);
    unsigned entries = chain(regular, u32(h + 48), dirs ? dirs : UINT32_MAX, root) / 128;
    if (!entries) exit(1);
    unsigned miniSize = streamSize(root, width), miniCount = miniSize / 64;
    unsigned char *data = allocate(count, width);
    Sectors mini = { data, allocate(count, width), allocate(miniCount + 1, 1), miniCount, 64 };
    unsigned tableSize = chain(regular, u32(h + 60), u32(h + 64), mini.fat);
    if (miniSize % 64 || miniCount * 4 > tableSize) exit(1);
    chain(regular, u32(root + 116), (miniSize + width - 1) / width, data);
    directory(root, entries, regular, mini);
    free(mini.used);
    free(mini.fat);
    free(data);
    free(root);
    free(regular.used);
    free(regular.fat);
}

int main(int argc, char **argv) {
    if (argc != 2) return 1;
    if (!strcmp(argv[1], "doc")) {
        int fd = open("source.doc", O_RDONLY | O_NOFOLLOW);
        struct stat st;
        if (fd < 0 || fstat(fd, &st) || !S_ISREG(st.st_mode) || st.st_nlink != 1 ||
            st.st_size <= 0 || st.st_size > LIMIT) return 1;
        void *source = mmap(NULL, st.st_size, PROT_READ, MAP_PRIVATE, fd, 0);
        if (source == MAP_FAILED || close(fd)) return 1;
        inspect(source, st.st_size);
        if (munmap(source, st.st_size)) return 1;
    } else if (strcmp(argv[1], "docx")) return 1;
    return convertWord(argv[1]);
}
