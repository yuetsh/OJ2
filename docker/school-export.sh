#!/usr/bin/env bash
#
# 在**服务器上**跑，给机房那台导出镜像。机房只在学校内网、拉不了 Docker Hub，
# 它的镜像都是从这里 docker save 过去的（见 docs/deploy.md「机房：拉不了镜像，从服务器搬」）。
#
# 不是给人直接跑的：机房那台拉镜像用的钥匙在服务器 /root/.ssh/authorized_keys 里绑定成
#
#   restrict,command="/root/OJDeploy/OJ2/docker/school-export.sh" ssh-ed25519 AAAA... oj2-school-pull
#
# 所以那把钥匙只能干这里的两件事，干不了别的（拿不到 shell、开不了转发）：
#
#   ssh 服务器 fingerprint          # 每个镜像一行「镜像 层摘要」
#   ssh 服务器 save 镜像...          # docker save | gzip，只认下面白名单里的镜像
#
# 层摘要是 RootFS.Layers 的 sha256：镜像 ID 在两边不一样（机房的 docker 用 containerd
# 存镜像，ID 是 manifest 的摘要），但层的 diff id 是按内容算的，搬过去不变，拿它比才准。

set -euo pipefail

# 机房 compose.school.yml 用到的全部镜像。加了新服务要在这里加上，否则机房拉不到
IMAGES=(oj2-api:latest oj2-web:latest oj2-judge-3:latest oj2-data-analysis-3:latest redis:8-alpine iconify/api:latest)

read -r -a args <<<"${SSH_ORIGINAL_COMMAND:-${*:-}}"

case "${args[0]:-}" in
  fingerprint)
    for img in "${IMAGES[@]}"; do
      printf '%s %s\n' "$img" "$(docker image inspect -f '{{json .RootFS.Layers}}' "$img" | sha256sum | cut -c1-64)"
    done
    ;;
  save)
    [ "${#args[@]}" -ge 2 ] || { echo "save 后面要跟镜像名" >&2; exit 2; }
    for img in "${args[@]:1}"; do
      ok=0
      for allowed in "${IMAGES[@]}"; do [ "$img" = "$allowed" ] && ok=1; done
      [ "$ok" = 1 ] || { echo "不在白名单里：$img" >&2; exit 2; }
    done
    # gzip -1：瓶颈是服务器的上行（约 1MB/s），压得再狠也省不了几秒，反而占 CPU
    docker save "${args[@]:1}" | gzip -1
    ;;
  *)
    echo "用法：fingerprint | save <镜像>..." >&2
    exit 2
    ;;
esac
