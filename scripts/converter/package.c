// Read ZIP entries directly in memory. No package path is passed to the filesystem.
#include <expat.h>
#include <string.h>
#include <strings.h>
#include <zlib.h>
#include "word-input.h"

enum { MAX_PARTS = 2048, EXPANDED = 128 * 1024 * 1024 };
typedef struct { char *id; int image; } Link;

typedef struct {
    char *name;
    const char *extension;
    Link *links;
    size_t linkCount, capacity;
    Bytes header;
    unsigned offset;
    Bytes data;
    unsigned size;
    int xml, image, overridden, defaulted;
} Part;

static void safeName(const char *name) {
    if (!*name || *name == '/' || strpbrk(name, "\\:") || strstr(name, "//"))
        exit(UNSUPPORTED);
    for (const char *p = name; *p; p++) {
        if ((p == name || p[-1] == '/') && *p == '.' &&
            (!p[1] || p[1] == '/' || (p[1] == '.' && (!p[2] || p[2] == '/')))) exit(UNSUPPORTED);
        if (*p == '%' && (!strncasecmp(p, "%2e", 3) || !strncasecmp(p, "%2f", 3) ||
            !strncasecmp(p, "%5c", 3) || !strncasecmp(p, "%25", 3) ||
            !strncasecmp(p, "%3a", 3) || !strncasecmp(p, "%00", 3))) exit(UNSUPPORTED);
    }
}

// Reject alternate names, encryption and Unix link metadata. Never follow them.
static void checkExtra(Bytes extra, unsigned length) {
    while (length) {
        if (length < 4 || u16(extra + 2) > length - 4) exit(1);
        unsigned type = u16(extra), size = 4 + u16(extra + 2);
        if (type == 0x7075 || type == 0x9901 || type == 0x756e ||
            (type == 0x000d && size > 16)) exit(UNSUPPORTED);
        extra += size;
        length -= size;
    }
}

static int byOffset(const void *a, const void *b) {
    const Part *x = a, *y = b;
    return (x->offset > y->offset) - (x->offset < y->offset);
}

static unsigned directory(Bytes source, size_t size, Part *parts, unsigned *end) {
    if (size < 4 || u32(source) != 0x04034b50) exit(UNSUPPORTED);
    if (size < 22) exit(1);
    size_t pos = size - 22;
    while (u32(source + pos) != 0x06054b50 || u16(source + pos + 20) != size - 22 - pos) {
        if (!pos || size - 22 - pos >= 65535) exit(1);
        pos--;
    }
    Bytes tail = source + pos;
    if (u32(tail + 4) || u16(tail + 8) != u16(tail + 10)) exit(1);
    *end = u32(tail + 16);
    if (*end > pos || u32(tail + 12) != pos - *end) exit(1);
    unsigned n = 0;
    for (Bytes h = source + *end; h < tail;) {
        if (tail - h < 46 || u32(h) != 0x02014b50 || u16(h + 34)) exit(1);
        if (n == MAX_PARTS) exit(TOO_LARGE);
        unsigned len = u16(h + 28), extra = u16(h + 30), record = 46 + len + extra + u16(h + 32);
        if (record > tail - h) exit(1);
        unsigned type = u16(h + 40) & 0170000;
        if ((type && type != 0100000 && type != 0040000) || memchr(h + 46, 0, len))
            exit(UNSUPPORTED);
        char *name = allocate(len + 1, 1);
        memcpy(name, h + 46, len);
        safeName(name);
        checkExtra(h + 46 + len, extra);
        parts[n++] = (Part){ .name = name, .header = h, .offset = u32(h + 42) };
        h += record;
    }
    if (!n || n != u16(tail + 10)) exit(1);
    qsort(parts, n, sizeof(*parts), byOffset);
    if (parts[0].offset) exit(1);
    return n;
}

// ZIP uses a raw DEFLATE stream. Leave one byte for detecting the first excess
// even if a member's declared expanded size is smaller than the available space.
static unsigned expand(Bytes input, unsigned length, unsigned char *out, unsigned remaining) {
    z_stream stream = { .next_in = (Bytef *)input, .avail_in = length,
                        .next_out = out, .avail_out = remaining + 1 };
    if (inflateInit2(&stream, -MAX_WBITS) != Z_OK) exit(1);
    int status = inflate(&stream, Z_FINISH);
    if (stream.total_out > remaining) exit(TOO_LARGE);
    if (status != Z_STREAM_END || stream.avail_in || inflateEnd(&stream) != Z_OK) exit(1);
    return stream.total_out;
}

static void readPart(Part *part, Bytes source, unsigned end, unsigned char *out, unsigned remaining) {
    if (part->offset > end || end - part->offset < 30) exit(1);
    Bytes local = source + part->offset, h = part->header;
    unsigned span = end - part->offset, flags = u16(h + 8), method = u16(h + 10);
    if ((flags | u16(local + 6)) & ~0x80e || (method != 0 && method != 8)) exit(UNSUPPORTED);
    unsigned name = u16(local + 26), extra = u16(local + 28), start = 30 + name + extra;
    if (u32(local) != 0x04034b50 || start > span || name != u16(h + 28) ||
        memcmp(local + 30, part->name, name) || memcmp(local + 6, h + 8, 4)) exit(1);
    checkExtra(local + 30 + name, extra);
    unsigned packed = u32(h + 20);
    if (packed > span - start) exit(1);
    unsigned rest = span - start - packed;
    if (flags & 8) {
        Bytes desc = local + start + packed;
        if (rest == 16 && u32(desc) == 0x08074b50) desc += 4;
        else if (rest != 12) exit(1);
        if (memcmp(desc, h + 16, 12)) exit(1);
        for (unsigned i = 0; i < 12; i += 4)
            if (u32(local + 14 + i) && u32(local + 14 + i) != u32(h + 16 + i)) exit(1);
    } else if (rest || memcmp(local + 14, h + 16, 12)) exit(1);
    if (method == 8) part->size = expand(local + start, packed, out, remaining);
    else {
        if (packed > remaining) exit(TOO_LARGE);
        memcpy(out, local + start, packed);
        part->size = packed;
    }
    if (part->size != u32(h + 24) || crc32(0, out, part->size) != u32(h + 16)) exit(1);
    part->data = out;
}

#define TYPES "http://schemas.openxmlformats.org/package/2006/content-types|"
#define RELS "http://schemas.openxmlformats.org/package/2006/relationships|"
#define WORD "http://schemas.openxmlformats.org/wordprocessingml/2006/main|"
#define STRICT "http://purl.oclc.org/ooxml/wordprocessingml/main|"
#define OFFICE_REL "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
#define STRICT_REL "http://purl.oclc.org/ooxml/officeDocument/relationships"
#define DRAWING "http://schemas.openxmlformats.org/drawingml/2006/main|"
#define STRICT_DRAWING "http://purl.oclc.org/ooxml/drawingml/main|"
#define MAIN "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"

typedef struct {
    Part *parts, *main, *declared, *current, *relationships;
    Part *extensions[MAX_PARTS];
    unsigned count, depth, bodies, documents;
    enum { CONTENT, ROOT, LINKS, DOCUMENT, OTHER } role;
    int strict;
} Package;

static int byName(const void *a, const void *b) {
    const Part *x = a, *y = b;
    return strcasecmp(x->name, y->name);
}

static Part *lookup(Package *pkg, const char *name, int failure) {
    Part key = { .name = (char *)name };
    Part *part = bsearch(&key, pkg->parts, pkg->count, sizeof(Part), byName);
    if (!part && failure) exit(failure);
    return part;
}

static const char *attribute(const char **attrs, const char *key) {
    for (; *attrs; attrs += 2) if (!strcmp(*attrs, key)) return attrs[1];
    return "";
}

static void rejectActive(const char *value) {
    for (; *value; value++) {
        if (!strncasecmp(value, "macroenabled", 12) || !strncasecmp(value, "vbaproject", 10) ||
            !strncasecmp(value, "vbadata", 7)) exit(UNSUPPORTED);
    }
}

static int byExtension(const void *a, const void *b) {
    const Part *const *x = a, *const *y = b;
    return strcasecmp((*x)->extension, (*y)->extension);
}

// Binary search over cached extensions. Each matching group is processed once,
// even when many Default declarations refer to extensions absent from the ZIP.
static unsigned firstExtension(Package *pkg, const char *extension) {
    unsigned lo = 0, hi = pkg->count;
    while (lo < hi) {
        unsigned mid = lo + (hi - lo) / 2;
        if (strcasecmp(pkg->extensions[mid]->extension, extension) < 0) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

static void contentType(Package *pkg, const char *name, const char **attrs) {
    if (pkg->depth == 1 && !strcmp(name, TYPES "Types")) return;
    int override = !strcmp(name, TYPES "Override");
    if (pkg->depth != 2 || (!override && strcmp(name, TYPES "Default"))) exit(UNSUPPORTED);
    const char *mime = attribute(attrs, "ContentType");
    const char *part = attribute(attrs, override ? "PartName" : "Extension");
    if (!*mime || !*part || (override && *part != '/')) exit(UNSUPPORTED);
    rejectActive(mime);
    size_t len = strlen(mime);
    int xml = (len >= 4 && !strcasecmp(mime + len - 4, "+xml")) || !strcasecmp(mime, "application/xml");
    int image = !strncasecmp(mime, "image/", 6) && mime[6];
    if (override) {
        Part *entry = lookup(pkg, part + 1, UNSUPPORTED);
        if (entry->overridden) exit(UNSUPPORTED);
        entry->overridden = 1;
        entry->xml = xml;
        entry->image = image;
        if (!strcasecmp(mime, MAIN)) {
            if (entry != pkg->main) exit(UNSUPPORTED);
            pkg->declared = entry;
        } else if (entry == pkg->main) exit(UNSUPPORTED);
    } else {
        for (unsigned i = firstExtension(pkg, part); i < pkg->count; ++i) {
            Part *entry = pkg->extensions[i];
            if (strcasecmp(entry->extension, part)) break;
            if (entry->defaulted) exit(UNSUPPORTED);
            entry->defaulted = 1;
            if (entry->overridden) continue;
            entry->xml = xml;
            entry->image = image;
            if (entry == pkg->main && !strcasecmp(mime, MAIN)) pkg->declared = entry;
        }
    }
}

// Resolve only internal package references. A relationship part is one
// directory deeper than the part it describes, e.g. word/_rels/document.xml.rels.
static Part *resolve(Package *pkg, const char *path, int main) {
    const char *name = pkg->current->name;
    size_t prefix = 0;
    if (*path == '/') path++;
    else {
        const char *last = strrchr(name, '/');
        if (!last || last - name < 5 || strncmp(last - 5, "_rels", 5)) exit(UNSUPPORTED);
        prefix = last - 5 - name;
        if (prefix && name[prefix - 1] != '/') exit(UNSUPPORTED);
    }
    while (!strncmp(path, "../", 3) || !strncmp(path, "./", 2)) {
        if (path[1] == '.') {
            if (!prefix) exit(UNSUPPORTED);
            do { prefix--; } while (prefix && name[prefix - 1] != '/');
            path++;
        }
        path += 2;
    }
    size_t length = strcspn(path, "#");
    if (prefix + length > UINT16_MAX || !length || (main && path[length])) exit(UNSUPPORTED);
    char *target = allocate(prefix + length + 1, 1);
    memcpy(target, name, prefix);
    memcpy(target + prefix, path, length);
    safeName(target);
    Part *part = lookup(pkg, target, main ? UNSUPPORTED : 1);
    free(target);
    return part;
}

static int byId(const void *a, const void *b) {
    const Link *x = a, *y = b;
    return strcmp(x->id, y->id);
}

static Link *appendLink(Part *part, const char *id) {
    if (part->linkCount == part->capacity) {
        // Each stored ID comes from a distinct relationship in the bounded XML.
        part->capacity = part->capacity ? 2 * part->capacity : 8;
        part->links = realloc(part->links, part->capacity * sizeof(Link));
        if (!part->links) exit(1);
    }
    Link *link = &part->links[part->linkCount++];
    *link = (Link){ .id = strdup(id) };
    if (!link->id) exit(1);
    return link;
}

static void relationship(Package *pkg, const char *name, const char **attrs) {
    if (pkg->depth == 1 && !strcmp(name, RELS "Relationships")) return;
    if (pkg->depth != 2 || strcmp(name, RELS "Relationship")) exit(UNSUPPORTED);
    const char *type = attribute(attrs, "Type"), *mode = attribute(attrs, "TargetMode");
    const char *path = attribute(attrs, "Target");
    const char *id = attribute(attrs, "Id");
    if (!*type || !*path || !*id) exit(UNSUPPORTED);
    Link *link = appendLink(pkg->current, id);
    rejectActive(type);
    int main = pkg->role == ROOT &&
        (!strcmp(type, OFFICE_REL "/officeDocument") ||
         !strcmp(type, STRICT_REL "/officeDocument"));
    if (!main && !strcmp(mode, "External")) return; // Inert, never resolved.
    if (*mode && strcmp(mode, "Internal")) exit(UNSUPPORTED);
    Part *target = resolve(pkg, path, main);
    link->image = target->image && target->size &&
        (!strcmp(type, OFFICE_REL "/image") || !strcmp(type, STRICT_REL "/image"));
    if (main) {
        pkg->documents++;
        pkg->main = target;
    }
}

// The same relationship ID can refer to different media in a header and the body.
static Part *linksFor(Package *pkg, const char *name) {
    const char *slash = strrchr(name, '/');
    size_t prefix = slash ? (size_t)(slash + 1 - name) : 0;
    size_t length = strlen(name);
    char *path = allocate(length + sizeof("_rels/.rels"), 1);
    memcpy(path, name, prefix);
    memcpy(path + prefix, "_rels/", 6);
    memcpy(path + prefix + 6, name + prefix, length - prefix);
    memcpy(path + length + 6, ".rels", sizeof(".rels"));
    Part *links = lookup(pkg, path, 0);
    free(path);
    return links;
}

static void embeddedImage(Package *pkg, const char **attrs) {
    for (; *attrs; attrs += 2) {
        if (strcmp(*attrs, OFFICE_REL "|embed") && strcmp(*attrs, STRICT_REL "|embed")) continue;
        Part *part = pkg->relationships;
        if (!part || !part->linkCount) exit(1);
        Link key = { .id = (char *)attrs[1] };
        Link *link = bsearch(&key, part->links, part->linkCount, sizeof(Link), byId);
        if (!link || !link->image) exit(1);
    }
}

static void start(void *data, const char *name, const char **attrs) {
    Package *pkg = data;
    pkg->depth++;
    if (pkg->role == CONTENT) contentType(pkg, name, attrs);
    else if (pkg->role == ROOT || pkg->role == LINKS) relationship(pkg, name, attrs);
    else if (pkg->role == DOCUMENT) {
        if (pkg->depth == 1) {
            pkg->strict = !strcmp(name, STRICT "document");
            if (!pkg->strict && strcmp(name, WORD "document")) exit(UNSUPPORTED);
        } else if (pkg->depth == 2 && !strcmp(name, pkg->strict ? STRICT "body" : WORD "body")) {
            pkg->bodies++;
        }
    }
    if (!strcmp(name, DRAWING "blip") || !strcmp(name, STRICT_DRAWING "blip"))
        embeddedImage(pkg, attrs);
    if (!strcmp(name, WORD "writeProtection") || !strcmp(name, STRICT "writeProtection")) {
        // A read-only recommendation alone does not reserve writes with a password.
        const char *key = !strcmp(name, WORD "writeProtection") ? WORD "recommended" : STRICT "recommended";
        const char *v = attribute(attrs, key);
        if (!*v || attrs[2] || (strcmp(v, "true") && strcmp(v, "on") && strcmp(v, "1") &&
                               strcmp(v, "false") && strcmp(v, "off") && strcmp(v, "0")))
            exit(UNSUPPORTED);
    }
    if (!strcmp(name, WORD "documentProtection") || !strcmp(name, STRICT "documentProtection")) {
        const char *flag = attribute(attrs, !strcmp(name, WORD "documentProtection")
                                           ? WORD "enforcement" : STRICT "enforcement");
        if (*flag && strcmp(flag, "0") && strcmp(flag, "false") && strcmp(flag, "off"))
            exit(UNSUPPORTED);
    }
}

static void finish(void *data, const char *name) {
    (void)name;
    Package *pkg = data;
    pkg->depth--;
}

static void refuseDTD(void *data, const char *name, const char *systemId,
                      const char *publicId, int internal) {
    (void)data; (void)name; (void)systemId; (void)publicId; (void)internal;
    exit(UNSUPPORTED);
}

static void parse(Package *pkg, Part *part) {
    pkg->current = part;
    XML_Parser parser = XML_ParserCreateNS(NULL, '|');
    if (!parser) exit(1);
    XML_SetUserData(parser, pkg);
    XML_SetElementHandler(parser, start, finish);
    XML_SetStartDoctypeDeclHandler(parser, refuseDTD);
    if (XML_Parse(parser, (const char *)part->data, part->size, XML_TRUE) != XML_STATUS_OK)
        exit(1);
    XML_ParserFree(parser);
    if (part->linkCount > 1) {
        qsort(part->links, part->linkCount, sizeof(Link), byId);
        for (size_t i = 1; i < part->linkCount; i++)
            if (!byId(&part->links[i - 1], &part->links[i])) exit(1);
    }
}

static void validate(Part *parts, unsigned count) {
    Package pkg = { .parts = parts, .count = count, .role = ROOT };
    qsort(parts, count, sizeof(*parts), byName);
    for (unsigned i = 0; i < count; i++) {
        if (i && !byName(&parts[i - 1], &parts[i])) exit(UNSUPPORTED);
        const char *ext = strrchr(parts[i].name, '.');
        parts[i].extension = ext ? ext + 1 : "";
        pkg.extensions[i] = &parts[i];
    }
    qsort(pkg.extensions, count, sizeof(Part *), byExtension);
    Part *root = lookup(&pkg, "_rels/.rels", UNSUPPORTED);
    Part *types = lookup(&pkg, "[Content_Types].xml", UNSUPPORTED);
    parse(&pkg, root);
    if (pkg.documents != 1 || pkg.main == root || pkg.main == types) exit(UNSUPPORTED);
    pkg.role = CONTENT;
    parse(&pkg, types);
    if (pkg.main != pkg.declared) exit(UNSUPPORTED);
    // Resolve all relationship parts first, independent of the archive or filename order.
    pkg.role = LINKS;
    for (Part *part = parts; part < parts + count; part++) {
        if (part != root && !strcasecmp(part->extension, "rels")) parse(&pkg, part);
    }
    for (Part *part = parts; part < parts + count; part++) {
        if (part == root || part == types) continue;
        const char *base = strrchr(part->name, '/');
        base = base ? base + 1 : part->name;
        if (!strcasecmp(base, "vbaProject.bin") || !strcasecmp(base, "vbaData.xml"))
            exit(UNSUPPORTED);
        if (part == pkg.main) pkg.role = DOCUMENT;
        else if (!strcasecmp(part->extension, "rels")) continue;
        else if (part->xml || !strcasecmp(part->extension, "xml")) pkg.role = OTHER;
        else continue;
        pkg.relationships = linksFor(&pkg, part->name);
        parse(&pkg, part);
    }
    if (pkg.bodies != 1) exit(UNSUPPORTED);
}

void inspectPackage(Bytes source, size_t size) {
    Part *parts = allocate(MAX_PARTS, sizeof(Part));
    unsigned end, used = 0, count = directory(source, size, parts, &end);
    unsigned char *output = allocate(EXPANDED + 1, 1);
    for (unsigned i = 0; i < count; i++) {
        unsigned stop = i + 1 == count ? end : parts[i + 1].offset;
        if (stop > end) exit(1);
        readPart(&parts[i], source, stop, output + used, EXPANDED - used);
        used += parts[i].size;
    }
    validate(parts, count);
    for (unsigned i = 0; i < count; i++) {
        for (size_t j = 0; j < parts[i].linkCount; j++) free(parts[i].links[j].id);
        free(parts[i].links);
        free(parts[i].name);
    }
    free(output);
    free(parts);
}
