// LibreOfficeKit uses Writer in-process. The soffice CLI needs an IPC socket
// even with a unique profile, which the conversion policy deliberately forbids.
#include <dlfcn.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include <LibreOfficeKit/LibreOfficeKit.h>

#define OFFICE "/usr/lib/libreoffice/program"
static const char rules[] =
    "<oor:items xmlns:oor=\"http://openoffice.org/2001/registry\">"
    "<item oor:path=\"/org.openoffice.Office.Common/Security/Scripting\">"
    "<prop oor:name=\"DisableMacrosExecution\" oor:op=\"fuse\"><value>true</value></prop>"
    "<prop oor:name=\"DisableActiveContent\" oor:op=\"fuse\"><value>true</value></prop>"
    "<prop oor:name=\"BlockUntrustedRefererLinks\" oor:op=\"fuse\"><value>true</value></prop></item>"
    "<item oor:path=\"/org.openoffice.Office.Writer/Content/Update\">"
    "<prop oor:name=\"Link\" oor:op=\"fuse\"><value>2</value></prop>"
    "<prop oor:name=\"Field\" oor:op=\"fuse\"><value>false</value></prop>"
    "<prop oor:name=\"Chart\" oor:op=\"fuse\"><value>false</value></prop></item></oor:items>";

int main(int argc, char **argv) {
    char path[96], profile[128], input[128], output[128];
    if (argc != 2 || (strcmp(argv[1], "doc") && strcmp(argv[1], "docx")) ||
        !getcwd(path, sizeof path) || mkdir("profile", 0700) || mkdir("profile/user", 0700)) return 1;
    FILE *config = fopen("profile/user/registrymodifications.xcu", "wx");
    if (!config || fputs(rules, config) == EOF || fclose(config)) return 1;
    snprintf(profile, sizeof profile, "file://%s/profile", path);
    snprintf(input, sizeof input, "file://%s/source.%s", path, argv[1]);
    snprintf(output, sizeof output, "file://%s/source.pdf", path);
    void *library = dlopen(OFFICE "/libmergedlo.so", RTLD_NOW | RTLD_GLOBAL);
    if (!library) return 1;
    LibreOfficeKit *(*init)(const char *, const char *) = dlsym(library, "libreofficekit_hook_2");
    LibreOfficeKit *kit = init ? init(OFFICE, profile) : NULL;
    if (!kit) return 1;
    LibreOfficeKitDocument *doc = kit->pClass->documentLoad(kit, input);
    int success = doc && doc->pClass->saveAs(doc, output, "pdf", NULL);
    if (doc) doc->pClass->destroy(doc);
    kit->pClass->destroy(kit);
    return success ? 0 : 1;
}
