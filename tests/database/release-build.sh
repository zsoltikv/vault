#!/usr/bin/env bash
# Extract only the installed headers and library from the same offline PG17
# image as the native suite. No package installation, mount or image pull.
set -euo pipefail
out=node_modules/.phase8-native
mkdir -p "$out"
image=public.ecr.aws/supabase/postgres:17.12.0.009
offline=(docker --host unix:///var/run/docker.sock run --rm --pull=never --network none --user postgres --entrypoint /bin/sh "$image" -ec)
"${offline[@]}" 'cd "$(dirname "$(readlink -f "$(which psql)")")/../include"; tar -cf - libpq-fe.h postgres_ext.h pg_config_ext.h' | tar -xf - -C "$out"
"${offline[@]}" 'cat "$(pg_config --libdir)/libpq.so.5"' > "$out/libpq.so.5"
gcc -std=c17 -O2 -Wall -Wextra -Werror -I"$out" server/oracle/libpq.c -L"$out" -Wl,-rpath,'$ORIGIN' -l:libpq.so.5 -o "$out/oracle-libpq"
