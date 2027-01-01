// Separate qualification binary. No probe is selectable by the document launcher.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <string.h>
#include <stdlib.h>
#include <unistd.h>
#include <sys/socket.h>
#include <sys/resource.h>
#include "policy.h"

static int limit(int resource, rlim_t amount) {
    struct rlimit value;
    return !getrlimit(resource, &value) && value.rlim_cur == amount && value.rlim_max == amount;
}

int main(int argc, char **argv) {
    if (argc == 1) confine((char *[]){"/opt/material/probe", "child", NULL}, NULL, NULL);
    if (argc != 2 || strcmp(argv[1], "child") || getenv("MATERIAL_SENTINEL") ||
        !limit(RLIMIT_AS, 1UL << 30) || !limit(RLIMIT_NPROC, 32) ||
        fcntl(9, F_GETFD) != -1 || errno != EBADF) return 1;
    char text[2];
    int fd = open("allowed", O_RDONLY);
    int out = open("written", O_CREAT | O_EXCL | O_WRONLY, 0600);
    if (fd < 0 || read(fd, text, 2) != 2 || memcmp(text, "ok", 2) ||
        out < 0 || write(out, text, 2) != 2 ||
        open("/etc/ld.so.cache", O_RDONLY) < 0) return 2;
    if (open("../unrelated", O_RDONLY) != -1 || errno != EACCES ||
        open("indirect", O_RDONLY) != -1 || errno != EACCES ||
        open("../outside", O_CREAT | O_WRONLY, 0600) != -1 || errno != EACCES ||
        open("/etc/ld.so.cache", O_WRONLY) != -1 ||
        open("/proc/self/environ", O_RDONLY) != -1) return 3;
    if (socket(AF_INET, SOCK_STREAM, 0) != -1 || errno != EPERM ||
        socket(AF_UNIX, SOCK_STREAM, 0) != -1 || errno != EPERM) return 4;
    struct rlimit parent;
    if (prlimit(getppid(), RLIMIT_AS, NULL, &parent) != -1 || errno != EPERM ||
        fork() != -1 || errno != EPERM) return 7;
    execl("/bin/sh", "sh", "-c", "exit 5", NULL);
    return errno == EACCES ? 0 : 6;
}
