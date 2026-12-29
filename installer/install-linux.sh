#!/usr/bin/env bash
# FOSSEverything: configurable launcher installer and in-place updater for Linux.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_PREFIX="${HOME}/.local/opt/FOSSEverything"
PREFIX="${DEFAULT_PREFIX}"
EXISTING_PATH=""
SEARCH_DIR=""
IN_PLACE=0
UPDATE_ONLY=0
LINK_CLI=1
THEME=""
UI_SCALE=""
SIDEBAR=""
STARTUP_VIEW=""
UNINSTALL=0
ASSUME_YES=0
ARGS_GIVEN=$#

usage() {
    cat <<'EOF'
Usage: ./install.sh [options]

  --prefix DIR        Fresh install folder (default: ~/.local/opt/FOSSEverything)
  --existing PATH     Existing FOSSEverything binary or install folder to update in place
  --search DIR        Folder to search for an existing FOSSEverything installation
  --in-place          Do not copy; register the launcher for the current folder
  --no-cli-link       Skip the ~/.local/bin/fosseverything command
  --theme ID          First-run theme: dark, light, solarized, monokai,
                      cyberpunk, burnt_orange, burnt_orange_dark
  --ui-scale N        First-run interface scale, 0.5 to 2.5 (for example 1.25)
  --sidebar MODE      First-run sidebar layout: expanded or collapsed
  --startup-view ID   First-run view: home, pdf, images, media, converter,
                      data, model3d, network_monitor
  --uninstall         Remove the launcher, menu entry, and installed copy
  -y, --yes           Never prompt; auto-update if detected, else install to prefix
  -h, --help          Show this help
EOF
}

while [ $# -gt 0 ]; do
    case "$1" in
        --prefix) PREFIX="${2:?--prefix needs a directory}"; shift 2 ;;
        --existing) EXISTING_PATH="${2:?--existing needs a path}"; shift 2 ;;
        --search) SEARCH_DIR="${2:?--search needs a directory}"; shift 2 ;;
        --in-place) IN_PLACE=1; shift ;;
        --no-cli-link) LINK_CLI=0; shift ;;
        --theme) THEME="${2:?--theme needs an id}"; shift 2 ;;
        --ui-scale) UI_SCALE="${2:?--ui-scale needs a number}"; shift 2 ;;
        --sidebar) SIDEBAR="${2:?--sidebar needs expanded or collapsed}"; shift 2 ;;
        --startup-view) STARTUP_VIEW="${2:?--startup-view needs a view id}"; shift 2 ;;
        --uninstall) UNINSTALL=1; shift ;;
        -y|--yes) ASSUME_YES=1; shift ;;
        -h|--help) usage; exit 0 ;;
        *) echo "[ERROR] Unknown option: $1" >&2; usage >&2; exit 2 ;;
    esac
done

resolve_path() {
    local target="$1"
    if command -v readlink >/dev/null 2>&1 && readlink -f "$target" >/dev/null 2>&1; then
        readlink -f "$target"
    else
        printf '%s\n' "$target"
    fi
}

inspect_candidate() {
    local cand="$1"
    [ -n "$cand" ] || return 1
    if [ -f "$cand" ] && [ "$(basename "$(resolve_path "$cand")")" = "FOSSEverything" ]; then
        local dir
        dir="$(dirname "$(resolve_path "$cand")")"
        [ "$dir" != "$(resolve_path "$SCRIPT_DIR")" ] && printf '%s\n' "$dir" && return 0
    elif [ -d "$cand" ] && [ -f "$cand/FOSSEverything" ]; then
        local dir
        dir="$(resolve_path "$cand")"
        [ "$dir" != "$(resolve_path "$SCRIPT_DIR")" ] && printf '%s\n' "$dir" && return 0
    fi
    return 1
}

search_folder_for_install() {
    local root="$1"
    [ -d "$root" ] || return 1
    local found=""
    found="$(find "$root" -maxdepth 5 -type f -name "FOSSEverything" 2>/dev/null | head -n 1 || true)"
    if [ -n "$found" ] && [ -f "$found" ]; then
        inspect_candidate "$found" && return 0
    fi
    return 1
}

detect_existing_install() {
    local cmd_path=""
    for bin in fosseverything FOSSEverything; do
        cmd_path="$(command -v "$bin" 2>/dev/null || true)"
        if [ -n "$cmd_path" ]; then
            inspect_candidate "$cmd_path" && return 0
        fi
    done
    for cand in \
        "${HOME}/.local/bin/fosseverything" \
        "${DEFAULT_PREFIX}" \
        "${HOME}/.local/share/FOSSEverything" \
        "/opt/FOSSEverything" \
        "/usr/local/share/FOSSEverything"; do
        inspect_candidate "$cand" && return 0
    done
    for app_dir in "${HOME}/.local/share/applications" "/usr/share/applications"; do
        [ -d "$app_dir" ] || continue
        local desktop_exec=""
        desktop_exec="$(grep -Rho "^Exec=.*FOSSEverything" "$app_dir" 2>/dev/null | head -n 1 | sed 's/^Exec=//; s/ .*//' || true)"
        if [ -n "$desktop_exec" ]; then
            inspect_candidate "$desktop_exec" && return 0
        fi
    done
    return 1
}

ask() {
    local reply
    read -r -p "$1 [$2]: " reply
    echo "${reply:-$2}"
}

if [ "${UNINSTALL}" -eq 1 ]; then
    existing="$(detect_existing_install || true)"
    for candidate in "${existing}" "${PREFIX}" "${SCRIPT_DIR}"; do
        if [ -n "${candidate}" ] && [ -x "${candidate}/FOSSEverything" ]; then
            "${candidate}/FOSSEverything" --uninstall-desktop || true
            break
        fi
    done
    rm -f "${HOME}/.local/bin/fosseverything"
    target_rm="${existing:-${PREFIX}}"
    if [ -n "${target_rm}" ] && [ -d "${target_rm}" ] && [ "${target_rm}" != "${SCRIPT_DIR}" ]; then
        rm -rf "${target_rm}"
    fi
    echo "FOSSEverything removed. Preferences remain in ~/.fosseverything (delete it manually to reset)."
    exit 0
fi

if [ ! -f "${SCRIPT_DIR}/FOSSEverything" ]; then
    echo "[ERROR] FOSSEverything executable not found in ${SCRIPT_DIR}" >&2
    exit 1
fi

TARGET=""
if [ "${IN_PLACE}" -eq 1 ]; then
    TARGET="${SCRIPT_DIR}"
elif [ -n "${EXISTING_PATH}" ]; then
    TARGET="$(inspect_candidate "${EXISTING_PATH}" || true)"
    if [ -z "${TARGET}" ]; then
        echo "[ERROR] Existing FOSSEverything not found at ${EXISTING_PATH}" >&2
        exit 1
    fi
    UPDATE_ONLY=1
elif [ -n "${SEARCH_DIR}" ]; then
    TARGET="$(search_folder_for_install "${SEARCH_DIR}" || true)"
    if [ -z "${TARGET}" ]; then
        echo "[ERROR] Existing FOSSEverything not found under ${SEARCH_DIR}" >&2
        exit 1
    fi
    UPDATE_ONLY=1
else
    DETECTED="$(detect_existing_install || true)"
    if [ -n "${DETECTED}" ]; then
        if [ "${ASSUME_YES}" -eq 0 ] && [ -t 0 ]; then
            if [ "$(ask "Existing FOSSEverything detected at ${DETECTED}. Update in place? (y/n)" 'y')" = "y" ]; then
                TARGET="${DETECTED}"
                UPDATE_ONLY=1
            else
                custom_path="$(ask 'Specify another file path or folder to search (blank to cancel)' '')"
                if [ -z "${custom_path}" ]; then
                    echo "Update cancelled. Preferences remain in ~/.fosseverything."
                    exit 0
                fi
                TARGET="$(inspect_candidate "${custom_path}" || search_folder_for_install "${custom_path}" || true)"
                if [ -z "${TARGET}" ]; then
                    echo "[ERROR] Existing FOSSEverything not found at ${custom_path}" >&2
                    exit 1
                fi
                UPDATE_ONLY=1
            fi
        else
            TARGET="${DETECTED}"
            UPDATE_ONLY=1
        fi
    elif [ "${ARGS_GIVEN}" -eq 0 ] && [ "${ASSUME_YES}" -eq 0 ] && [ -t 0 ]; then
        echo "FOSSEverything setup (press Enter to accept each default)"
        custom_path="$(ask 'No install auto-detected. Enter existing file path or folder to search (blank = fresh install)' '')"
        if [ -n "${custom_path}" ]; then
            TARGET="$(inspect_candidate "${custom_path}" || search_folder_for_install "${custom_path}" || true)"
            if [ -z "${TARGET}" ]; then
                echo "[ERROR] Existing FOSSEverything not found at ${custom_path}" >&2
                exit 1
            fi
            UPDATE_ONLY=1
        else
            if [ "$(ask 'Copy the app to a permanent folder? (y/n)' 'y')" = "y" ]; then
                TARGET="$(ask 'Install folder' "${DEFAULT_PREFIX}")"
            else
                IN_PLACE=1
                TARGET="${SCRIPT_DIR}"
            fi
            if [ "$(ask 'Add a fosseverything command to ~/.local/bin? (y/n)' 'y')" != "y" ]; then
                LINK_CLI=0
            fi
            THEME="$(ask 'Theme (dark, light, solarized, monokai, cyberpunk, burnt_orange, burnt_orange_dark)' 'dark')"
            UI_SCALE="$(ask 'Interface scale (0.5 to 2.5)' '1.0')"
            SIDEBAR="$(ask 'Sidebar layout (expanded or collapsed)' 'expanded')"
            STARTUP_VIEW="$(ask 'Startup workspace (home, pdf, images, media, converter, data, model3d, network_monitor)' 'home')"
        fi
    else
        TARGET="${PREFIX}"
    fi
fi

if [ "${IN_PLACE}" -eq 0 ] && [ "$(resolve_path "${TARGET}")" != "$(resolve_path "${SCRIPT_DIR}")" ]; then
    if [ "${UPDATE_ONLY}" -eq 1 ]; then
        echo "Updating existing installation in place at ${TARGET} (preserving ~/.fosseverything, ~/.u2net, and existing files)..."
    else
        echo "Copying files to ${TARGET}..."
    fi
    mkdir -p "${TARGET}"
    cp -a "${SCRIPT_DIR}/." "${TARGET}/"
fi

BIN_PATH="${TARGET}/FOSSEverything"
chmod +x "${BIN_PATH}"

echo "Installing FOSSEverything desktop launcher..."
"${BIN_PATH}" --install-desktop

if [ "${LINK_CLI}" -eq 1 ]; then
    mkdir -p "${HOME}/.local/bin"
    ln -sf "${BIN_PATH}" "${HOME}/.local/bin/fosseverything"
fi

if [ "${UPDATE_ONLY}" -eq 0 ]; then
    CONFIGURE_ARGS=()
    [ -n "${THEME}" ] && CONFIGURE_ARGS+=("--theme=${THEME}")
    [ -n "${UI_SCALE}" ] && CONFIGURE_ARGS+=("--ui-scale=${UI_SCALE}")
    [ -n "${SIDEBAR}" ] && CONFIGURE_ARGS+=("--sidebar=${SIDEBAR}")
    [ -n "${STARTUP_VIEW}" ] && CONFIGURE_ARGS+=("--startup-view=${STARTUP_VIEW}")
    if [ ${#CONFIGURE_ARGS[@]} -gt 0 ]; then
        "${BIN_PATH}" --configure "${CONFIGURE_ARGS[@]}" || echo "[WARN] Could not apply preferences; change them in Settings."
    fi
fi

echo "Installation complete! FOSSEverything is now available in your application launcher."
