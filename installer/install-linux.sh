#!/usr/bin/env bash
# FOSSEverything: configurable launcher installer for Linux.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_PREFIX="${HOME}/.local/opt/FOSSEverything"
PREFIX="${DEFAULT_PREFIX}"
IN_PLACE=0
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

  --prefix DIR        Copy the app to DIR (default: ~/.local/opt/FOSSEverything)
  --in-place          Do not copy; register the launcher for the current folder
  --no-cli-link       Skip the ~/.local/bin/fosseverything command
  --theme ID          First-run theme: dark, light, solarized, monokai,
                      cyberpunk, burnt_orange, burnt_orange_dark
  --ui-scale N        First-run interface scale, 0.5 to 2.5 (for example 1.25)
  --sidebar MODE      First-run sidebar layout: expanded or collapsed
  --startup-view ID   First-run view: home, pdf, images, media, converter,
                      data, model3d, network_monitor
  --uninstall         Remove the launcher, menu entry, and installed copy
  -y, --yes           Never prompt; use defaults and the options above
  -h, --help          Show this help
EOF
}

while [ $# -gt 0 ]; do
    case "$1" in
        --prefix) PREFIX="${2:?--prefix needs a directory}"; shift 2 ;;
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

ask() {
    # ask "question" "default" -> echoes answer
    local reply
    read -r -p "$1 [$2]: " reply
    echo "${reply:-$2}"
}

if [ "${UNINSTALL}" -eq 1 ]; then
    for candidate in "${PREFIX}" "${SCRIPT_DIR}"; do
        if [ -x "${candidate}/FOSSEverything" ]; then
            "${candidate}/FOSSEverything" --uninstall-desktop || true
            break
        fi
    done
    rm -f "${HOME}/.local/bin/fosseverything"
    if [ -d "${PREFIX}" ] && [ "${PREFIX}" != "${SCRIPT_DIR}" ]; then
        rm -rf "${PREFIX}"
    fi
    echo "FOSSEverything removed. Preferences remain in ~/.fosseverything (delete it manually to reset)."
    exit 0
fi

if [ "${ARGS_GIVEN}" -eq 0 ] && [ "${ASSUME_YES}" -eq 0 ] && [ -t 0 ]; then
    echo "FOSSEverything setup (press Enter to accept each default)"
    if [ "$(ask 'Copy the app to a permanent folder? (y/n)' 'y')" = "y" ]; then
        PREFIX="$(ask 'Install folder' "${DEFAULT_PREFIX}")"
    else
        IN_PLACE=1
    fi
    if [ "$(ask 'Add a fosseverything command to ~/.local/bin? (y/n)' 'y')" != "y" ]; then
        LINK_CLI=0
    fi
    THEME="$(ask 'Theme (dark, light, solarized, monokai, cyberpunk, burnt_orange, burnt_orange_dark)' 'dark')"
    UI_SCALE="$(ask 'Interface scale (0.5 to 2.5)' '1.0')"
    SIDEBAR="$(ask 'Sidebar layout (expanded or collapsed)' 'expanded')"
    STARTUP_VIEW="$(ask 'Startup workspace (home, pdf, images, media, converter, data, model3d, network_monitor)' 'home')"
fi

if [ ! -f "${SCRIPT_DIR}/FOSSEverything" ]; then
    echo "[ERROR] FOSSEverything executable not found in ${SCRIPT_DIR}" >&2
    exit 1
fi

if [ "${IN_PLACE}" -eq 1 ]; then
    TARGET="${SCRIPT_DIR}"
else
    TARGET="${PREFIX}"
    if [ "${TARGET}" != "${SCRIPT_DIR}" ]; then
        if [ -x "${TARGET}/FOSSEverything" ]; then
            if [ "${ASSUME_YES}" -eq 0 ] && [ -t 0 ]; then
                if [ "$(ask "Existing FOSSEverything found in ${TARGET}. Update in place? (y/n)" 'y')" != "y" ]; then
                    echo "Update cancelled. Preferences remain in ~/.fosseverything."
                    exit 0
                fi
            fi
            echo "Updating existing installation in ${TARGET} (preserving ~/.fosseverything and ~/.u2net)..."
            rm -rf "${TARGET}/_internal"
        else
            echo "Copying files to ${TARGET}..."
        fi
        mkdir -p "${TARGET}"
        cp -a "${SCRIPT_DIR}/." "${TARGET}/"
    fi
fi

BIN_PATH="${TARGET}/FOSSEverything"
chmod +x "${BIN_PATH}"

echo "Installing FOSSEverything desktop launcher..."
"${BIN_PATH}" --install-desktop

if [ "${LINK_CLI}" -eq 1 ]; then
    mkdir -p "${HOME}/.local/bin"
    ln -sf "${BIN_PATH}" "${HOME}/.local/bin/fosseverything"
fi

CONFIGURE_ARGS=()
[ -n "${THEME}" ] && CONFIGURE_ARGS+=("--theme=${THEME}")
[ -n "${UI_SCALE}" ] && CONFIGURE_ARGS+=("--ui-scale=${UI_SCALE}")
[ -n "${SIDEBAR}" ] && CONFIGURE_ARGS+=("--sidebar=${SIDEBAR}")
[ -n "${STARTUP_VIEW}" ] && CONFIGURE_ARGS+=("--startup-view=${STARTUP_VIEW}")
if [ ${#CONFIGURE_ARGS[@]} -gt 0 ]; then
    "${BIN_PATH}" --configure "${CONFIGURE_ARGS[@]}" || echo "[WARN] Could not apply preferences; change them in Settings."
fi

echo "Installation complete! FOSSEverything is now available in your application launcher."
