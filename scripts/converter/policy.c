#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/landlock.h>
#include <linux/seccomp.h>
#include <sched.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>
#include "policy.h"

_Noreturn void reject(void) {
    fputs("422 conversion-failed\n", stderr);
    _exit(42);
}

static void allow(int rules, const char *path, unsigned long long rights) {
    int fd = open(path, O_PATH | O_CLOEXEC);
    struct landlock_path_beneath_attr entry = {.allowed_access = rights, .parent_fd = fd};
    if (fd < 0 || syscall(SYS_landlock_add_rule, rules, LANDLOCK_RULE_PATH_BENEATH, &entry, 0))
        reject();
    close(fd);
}

static void files(const char *program) {
    // ABI 3 closes the truncate gap. Handle every file right through that ABI.
    if (syscall(SYS_landlock_create_ruleset, NULL, 0, LANDLOCK_CREATE_RULESET_VERSION) < 3)
        reject();
    struct landlock_ruleset_attr policy = {
        .handled_access_fs = (LANDLOCK_ACCESS_FS_TRUNCATE << 1) - 1
    };
    int rules = syscall(SYS_landlock_create_ruleset, &policy, sizeof(policy), 0);
    if (rules < 0) reject();
    const int read = LANDLOCK_ACCESS_FS_READ_FILE, tree = read | LANDLOCK_ACCESS_FS_READ_DIR;
    const char *assets[] = {
        "/usr/lib/x86_64-linux-gnu", "/usr/lib/libreoffice", "/usr/lib/locale",
        "/usr/share/poppler", "/usr/share/fonts", "/usr/share/fontconfig", "/usr/share/libreoffice",
        "/usr/share/liblangtag", "/usr/share/libexttextcat", "/usr/share/mime",
        "/usr/share/glib-2.0", "/etc/fonts", "/etc/libreoffice", "/var/cache/fontconfig", NULL
    };
    for (int i = 0; assets[i]; ++i) allow(rules, assets[i], tree);
    allow(rules, "/etc/ld.so.cache", read);
    allow(rules, "/dev/urandom", read);
    allow(rules, "/dev/null", read | LANDLOCK_ACCESS_FS_WRITE_FILE);
    allow(rules, "/lib64/ld-linux-x86-64.so.2", read | LANDLOCK_ACCESS_FS_EXECUTE);
    allow(rules, program, read | LANDLOCK_ACCESS_FS_EXECUTE);
    allow(rules, ".", tree | LANDLOCK_ACCESS_FS_WRITE_FILE | LANDLOCK_ACCESS_FS_TRUNCATE |
        LANDLOCK_ACCESS_FS_MAKE_DIR | LANDLOCK_ACCESS_FS_MAKE_REG | LANDLOCK_ACCESS_FS_REMOVE_DIR |
        LANDLOCK_ACCESS_FS_REMOVE_FILE | LANDLOCK_ACCESS_FS_REFER);
    if (syscall(SYS_landlock_restrict_self, rules, 0)) reject();
    close(rules);
}

// Default-deny, including sockets, io_uring, ptrace, namespace changes and new processes.
// clone3 must report ENOSYS so libc falls back to the inspectable thread-only clone.
#define IS(n, skip) BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, n, 0, skip)
#define RESULT(n) BPF_STMT(BPF_RET | BPF_K, n)
#define ARG(field) BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, field))
#define OK(n) IS(SYS_##n, 1), RESULT(SECCOMP_RET_ALLOW)
static void restrict_calls(void) {
    struct sock_filter filters[] = {
        ARG(arch), BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, AUDIT_ARCH_X86_64, 1, 0),
        RESULT(SECCOMP_RET_KILL_PROCESS), ARG(nr),
        IS(SYS_clone3, 1), RESULT(SECCOMP_RET_ERRNO | ENOSYS),
        IS(SYS_clone, 4), ARG(args[0]),
        BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, CLONE_THREAD, 0, 1),
        RESULT(SECCOMP_RET_ALLOW), RESULT(SECCOMP_RET_ERRNO | EPERM),
        IS(SYS_prlimit64, 4), ARG(args[0]), IS(0, 1),
        RESULT(SECCOMP_RET_ALLOW), RESULT(SECCOMP_RET_ERRNO | EPERM),
        OK(execve), OK(exit), OK(exit_group), OK(arch_prctl), OK(getrlimit),
        OK(read), OK(write), OK(readv), OK(writev), OK(pread64), OK(pwrite64), OK(lseek),
        OK(openat), OK(close), OK(dup), OK(dup2), OK(dup3), OK(fcntl), OK(ioctl), OK(flock),
        OK(fsync), OK(fdatasync), OK(ftruncate), OK(truncate), OK(fallocate),
        OK(access), OK(faccessat), OK(faccessat2), OK(stat), OK(fstat), OK(lstat), OK(statx),
        OK(newfstatat), OK(statfs), OK(fstatfs), OK(readlink), OK(readlinkat), OK(getdents64),
        OK(getcwd), OK(chdir), OK(fchdir), OK(umask), OK(mkdir), OK(mkdirat), OK(rmdir),
        OK(rename), OK(renameat), OK(renameat2), OK(unlink), OK(unlinkat),
        OK(brk), OK(mmap), OK(mprotect), OK(mremap), OK(munmap), OK(madvise), OK(getrandom),
        OK(getpid), OK(getppid), OK(gettid), OK(getuid), OK(geteuid), OK(getgid), OK(getegid),
        OK(clock_gettime), OK(clock_getres), OK(gettimeofday), OK(nanosleep), OK(clock_nanosleep),
        OK(futex), OK(set_robust_list), OK(rseq), OK(set_tid_address), OK(sched_getaffinity),
        OK(sched_yield), OK(uname), OK(sysinfo), OK(getrusage), OK(rt_sigaction),
        OK(rt_sigprocmask), OK(rt_sigreturn), OK(sigaltstack), OK(rt_sigtimedwait),
        OK(pipe), OK(pipe2), OK(poll), OK(ppoll), OK(select), OK(pselect6), OK(eventfd2),
        RESULT(SECCOMP_RET_ERRNO | EPERM)
    };
    struct sock_fprog code = {.len = sizeof(filters) / sizeof(*filters), .filter = filters};
    if (prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &code)) reject();
}

_Noreturn void confine(char *const argv[], const char *source, const char *output) {
    char path[96], home[110], tmp[110];
    const char prefix[] = "/tmp/mindsprout-";
    struct stat st;
    if (getuid() != 10001 || geteuid() != getuid() || stat(".", &st) ||
        st.st_uid != getuid() || (st.st_mode & 0777) != 0700 ||
        !getcwd(path, sizeof path) || strncmp(path, prefix, sizeof(prefix)-1)) reject();
    char *id = path + sizeof(prefix)-1;
    if (strlen(id) < 6 || id[strspn(id, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")])
        reject();
    snprintf(home, sizeof home, "HOME=%s", path);
    snprintf(tmp, sizeof tmp, "TMPDIR=%s", path);
    char *env[] = {home, tmp, "LANG=C.UTF-8", "SAL_USE_VCLPLUGIN=svp", "MAX_CONCURRENCY=2", NULL};
    umask(077);
    struct rlimit memory = {1UL << 30, 1UL << 30}, tasks = {32, 32}, zero = {0, 0};
    if (close_range(3, ~0U, 0) || setrlimit(RLIMIT_AS, &memory) || setrlimit(RLIMIT_NPROC, &tasks) ||
        setrlimit(RLIMIT_CORE, &zero) || prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)) reject();
    files(argv[0]);
    restrict_calls();
    if (source && (lstat(source, &st) || !S_ISREG(st.st_mode) || st.st_nlink != 1 ||
        st.st_uid != getuid())) reject();
    int sink = open("/dev/null", O_RDWR | O_CLOEXEC);
    int errors = sink;
    // Poppler sometimes returns success after dropping a broken page. Keep its
    // diagnostics private to this job, never on the caller's stderr.
    if (!strcmp(argv[0], "/usr/bin/pdfinfo")) {
        int fd = open(source, O_RDONLY | O_NOFOLLOW);
        char signature[5];
        if (fd < 0) reject();
        ssize_t size = read(fd, signature, sizeof signature);
        if (close(fd) || size < 0) reject();
        if (size != sizeof signature || memcmp(signature, "%PDF-", 5)) _exit(45);
        errors = open("info.errors", O_CREAT | O_WRONLY | O_EXCL | O_CLOEXEC, 0600);
    } else if (!strcmp(argv[0], "/usr/bin/pdftotext")) {
        errors = open("text.errors", O_CREAT | O_WRONLY | O_EXCL | O_CLOEXEC, 0600);
    } else if (!strcmp(argv[0], "/usr/bin/pdfimages") || !strcmp(argv[0], "/usr/bin/pdftocairo") ||
               !strcmp(argv[0], "/usr/bin/pdftoppm")) {
        errors = open("visual.errors", O_CREAT | O_WRONLY | O_EXCL | O_CLOEXEC, 0600);
    }
    int out = output ? open(output, O_CREAT | O_WRONLY | O_EXCL | O_CLOEXEC, 0600) : sink;
    if (sink < 3 || out < 3 || errors < 3 || dup2(sink, 0) || dup2(out, 1) < 0 || dup2(errors, 2) < 0) reject();
    execve(argv[0], argv, env);
    reject();
}
