/* Use the device's CronoS parser in a host process. No command execution. */
#include "ccronexpr.h"
#include <stdio.h>
#include <stdlib.h>
int main(int argc, char **argv) {
    if (argc != 5) return 2;
    cron_expr rule = {0};
    const char *error = NULL;
    cron_parse_expr(argv[1], &rule, &error);
    if (error) {
        fprintf(stderr, "%s\n", error);
        return 1;
    }
    time_t current = strtoll(argv[2], NULL, 10);
    const time_t end = strtoll(argv[3], NULL, 10);
    const long limit = strtol(argv[4], NULL, 10);
    for (long i=0; i<limit; i++) {
        time_t next = cron_next(&rule, current);
        if (next <= current) return 3;
        if (next >= end) break;
        printf("%lld\n", (long long)next);
        current = next;
    }
    return 0;
}
