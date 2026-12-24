// One blocking libpq session per isolated worker. Credentials arrive on stdin,
// never via argv, shell, a URI or environment. No server error text on stdout.
#include <arpa/inet.h>
#include <libpq-fe.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static char *field(void) {
    uint32_t length;
    if (fread(&length, sizeof length, 1, stdin) != 1) exit(1);
    length = ntohl(length);
    if (length > 8 * 1024 * 1024) exit(1);
    char *value = malloc((size_t)length + 1);
    if (!value || fread(value, 1, length, stdin) != length ||
        memchr(value, 0, length)) exit(1);
    value[length] = 0;
    return value;
}

static void result(PGconn *db, PGresult *res, const char *sql) {
    ExecStatusType status = PQresultStatus(res);
    if (PQstatus(db) != CONNECTION_OK) exit(1);
    if (status != PGRES_COMMAND_OK && status != PGRES_TUPLES_OK) {
        const char *state = PQresultErrorField(res, PG_DIAG_SQLSTATE);
        if (!state || strlen(state) != 5) exit(1);
        printf("E%s\n", state);
        return;
    }
    if (!strcmp(sql, "commit") && (strcmp(PQcmdStatus(res), "COMMIT") ||
        PQtransactionStatus(db) != PQTRANS_IDLE)) exit(1);
    // The ORACLE store only projects one JSON head, one revision or a count
    // of RETURNING rows. Never expose a general multi-column query interface.
    if (PQnfields(res) > 1) exit(1);
    for (int i = 0; i < PQntuples(res); ++i) {
        const char *value = PQgetvalue(res, i, 0);
        if (strpbrk(value, "\r\n")) exit(1);
        printf("%c%s\n", !strcmp(PQfname(res, 0), "head") ? 'J' : 'R', value);
    }
    puts("OK");
}

int main(void) {
    char *host = field();
    char *port = field();
    char *ca = field();
    char *password = field();
    const char *keys[] = {"host","hostaddr","port","dbname","user","password",
        "sslmode","sslrootcert","ssl_min_protocol_version","gssencmode",
        "require_auth","connect_timeout","application_name",NULL};
    const char *values[] = {host,"127.0.0.1",port,"postgres","oracle_runtime",
        password,"verify-full",ca,"TLSv1.2","disable","scram-sha-256","2","oracle_local",NULL};
    PGconn *db = PQconnectdbParams(keys, values, 0);
    free(password);
    free(host);
    free(port);
    free(ca);
    if (!db || PQstatus(db) != CONNECTION_OK || !PQsslInUse(db)) {
        PQfinish(db);
        return 1;
    }
    puts("READY");
    fflush(stdout);
    int count;
    while ((count = fgetc(stdin)) != EOF) {
        if (count > 8) return 1;
        char *sql = field();
        const char *params[8] = {0};
        for (int i = 0; i < count; ++i) params[i] = field();
        PGresult *res = PQexecParams(db, sql, count, NULL, params, NULL, NULL, 0);
        if (!res) return 1;
        result(db, res, sql);
        PQclear(res);
        for (int i = 0; i < count; ++i) free((void *)params[i]);
        free(sql);
        fflush(stdout);
    }
    PQfinish(db);
    return 0;
}
