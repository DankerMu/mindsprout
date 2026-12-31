// Only the launcher and its separately linked synthetic probe can choose an executable.
_Noreturn void reject(void);
_Noreturn void confine(char *const argv[], const char *source, const char *output);
