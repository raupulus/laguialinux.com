#!/usr/bin/env bash

##
## Reemplaza o añade una variable VAR="VALOR" en un archivo .env de forma
## atómica y 100% portable (GNU/Linux y macOS BSD), soportando espacios,
## URLs con `/`, `|`, `&` y caracteres especiales sin escapar `sed`.
##
replace_or_add_var_in_file() {
    local FILE="${1}"
    local VAR="${2}"
    local VALUE_RAW="${3:-}"

    if [[ -z "${VALUE_RAW}" ]]; then
        return 0
    fi

    # Eliminar comillas envolventes si vinieran en el valor
    local CLEAN_VAL="${VALUE_RAW#\"}"
    CLEAN_VAL="${CLEAN_VAL%\"}"

    local LINE="${VAR}=\"${CLEAN_VAL}\""
    local TMP_FILE="${FILE}.tmp.$$"

    awk -v var="${VAR}" -v replacement="${LINE}" '
        BEGIN { replaced = 0 }
        $0 ~ "^[[:space:]]*" var "=" {
            if (!replaced) {
                print replacement
                replaced = 1
                next
            }
        }
        { print }
        END {
            if (!replaced) {
                print replacement
            }
        }
    ' "${FILE}" > "${TMP_FILE}"

    mv "${TMP_FILE}" "${FILE}"
    chmod ug+rw "${FILE}" 2>/dev/null || true
}
