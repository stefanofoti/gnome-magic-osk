# Container engine for check-compat.sh, container-test.sh and container-build.sh (to be sourced).
# Podman if available, otherwise Docker; choose it with OSK_ENGINE=podman|docker.
# Sets ENGINE, VOL_OPT (mount options) and USER_ARGS (user of the container).
ENGINE=${OSK_ENGINE:-}
if [ -z "$ENGINE" ]; then
    if command -v podman >/dev/null 2>&1; then
        ENGINE=podman
    elif command -v docker >/dev/null 2>&1; then
        ENGINE=docker
    else
        echo "podman or docker is required" >&2
        exit 2
    fi
fi
if [ "$ENGINE" = podman ]; then
    VOL_OPT=,Z                   # SELinux label of the mounts (Fedora)
    USER_ARGS=(--userns=keep-id) # the user of the container writes as the host user
else
    VOL_OPT=                     # Docker: the user of the container (tester) is not the host one
    USER_ARGS=()
fi
