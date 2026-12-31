#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include "policy.h"

int main(int argc, char **argv) {
    if (argc < 2) reject();
    const char *op = argv[1];
    if (argc == 3 && (!strcmp(op, "page") || !strcmp(op, "marks"))) {
        char *page = argv[2], name[16];
        if (!*page || *page == '0' || strlen(page) > 3 ||
            page[strspn(page, "0123456789")] || atoi(page) > 100) reject();
        if (!strcmp(op, "marks")) {
            // Inspect visible marks on the same media box as pdftoppm.
            snprintf(name, sizeof name, "marks-%s.svg", page);
            confine((char *[]){"/usr/bin/pdftocairo", "-svg", "-nocrop", "-f", page, "-l", page,
                "source.pdf", name, NULL}, "source.pdf", NULL);
        }
        snprintf(name, sizeof name, "page-%s", page);
        confine((char *[]){"/usr/bin/pdftoppm", "-singlefile", "-f", page, "-l", page,
            "-scale-to", "1600", "-png", "source.pdf", name, NULL}, "source.pdf", NULL);
    }
    if (argc != 2) reject();
    if (!strcmp(op, "info"))
        confine((char *[]){"/usr/bin/pdfinfo", "-f", "1", "-l", "100", "-box", "source.pdf", NULL}, "source.pdf", "info");
    if (!strcmp(op, "images"))
        confine((char *[]){"/usr/bin/pdfimages", "-list", "source.pdf", NULL}, "source.pdf", "images");
    if (!strcmp(op, "text"))
        confine((char *[]){"/usr/bin/pdftotext", "-bbox-layout", "source.pdf", "text.xml", NULL}, "source.pdf", NULL);
    if (!strcmp(op, "doc") || !strcmp(op, "docx"))
        confine((char *[]){"/opt/material/word", argv[1], NULL}, !strcmp(op, "doc") ? "source.doc" : "source.docx", NULL);
    reject();
}
