#!/usr/bin/env bash
#
# 在**机房那台上**起 OJ2（docker/compose.school.yml）。CI 在服务器部署成功之后跑它，
# 也可以手动跑：
#
#   cd /root/OJDeploy/OJ2
#   docker/school-deploy.sh            # 拉有变化的镜像 → 起栈 → 冒烟
#   docker/school-deploy.sh --check    # 只自检、只看哪些镜像要换，不动任何容器
#
# 机房只在学校内网，连不上 Docker Hub / npm，所以**不构建**：镜像全部从服务器搬
# （服务器上 docker/school-export.sh 导出，只搬层摘要变了的）。两边共用一个库，
# 机房跑的必须是服务器刚部署好的同一份 —— 这也是为什么不在机房单独编。
#
# 迁移不在这里跑：库在服务器上，服务器的 deploy.sh 已经迁过了。
#
# 前提（一次性的，见 docs/deploy.md「机房：拉不了镜像，从服务器搬」）：
#   - docker/.env.school 已经填好；
#   - /root/.ssh/oj2_school_pull 这把钥匙在服务器的 authorized_keys 里，绑定了 school-export.sh。

[ -n "${BASH_VERSION:-}" ] || exec bash "$0" "$@"

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
COMPOSE=(docker compose -f docker/compose.school.yml --env-file docker/.env.school)
SERVER=${OJ2_SERVER:-root@150.158.29.156}
PULL_KEY=${OJ2_PULL_KEY:-/root/.ssh/oj2_school_pull}
PULL=(ssh -n -o BatchMode=yes -o IdentitiesOnly=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=8 -i "$PULL_KEY" "$SERVER")

CHECK_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --check) CHECK_ONLY=1 ;;
    *) echo "未知参数：$arg（可用：--check）" >&2; exit 2 ;;
  esac
done

say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
ok()   { printf '    \033[32m✓\033[0m %s\n' "$*"; }
die()  { printf '\n\033[1;31m❌ %s\033[0m\n\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------- 自检
say "自检"

[ -f docker/.env.school ] || die "docker/.env.school 不存在（照 docker/.env.example 填，拓扑见 docs/deploy.md）"
DATA_DIR=$(sed -nE 's/^DATA_DIR=(.*)$/\1/p' docker/.env.school | tail -1)
[ -n "$DATA_DIR" ] || die "docker/.env.school 没设 DATA_DIR。不设就是 OJ2/data —— 空目录，判题全错、图片 404"
[ -n "$(ls -A "$DATA_DIR/backend/test_case" 2>/dev/null)" ] \
  || die "$DATA_DIR/backend/test_case 是空的。测试点由 Syncthing 从服务器同步过来，先看同步是不是断了"
ok "DATA_DIR=$DATA_DIR（$(ls "$DATA_DIR/backend/test_case" | wc -l) 个测试点目录）"
# 课件也靠 Syncthing 过来，但它是单独配的一个文件夹（「OJ courseware」），漏配不报错，只是在服务器上传的课件这边永远打不开。
# 空目录是正常的（还没人传课件），不存在才说明没配
[ -d "$DATA_DIR/backend/courseware" ] \
  || die "$DATA_DIR/backend/courseware 不存在。课件靠 Syncthing 的「OJ courseware」文件夹同步，先在两边把它配上（docs/deploy.md 机房「一次性的准备」）"

[ -r "$PULL_KEY" ] || die "拉镜像的钥匙 $PULL_KEY 不存在"
remote=$("${PULL[@]}" fingerprint) || die "连不上服务器导出镜像（$SERVER，钥匙 $PULL_KEY）"
ok "服务器可达"

# ---------------------------------------------------------------- 镜像
say "对比镜像"

need=()
while read -r img fp; do
  [ -n "$img" ] || continue
  local_fp=$(docker image inspect -f '{{json .RootFS.Layers}}' "$img" 2>/dev/null | sha256sum | cut -c1-64) || true
  if docker image inspect "$img" >/dev/null 2>&1 && [ "$local_fp" = "$fp" ]; then
    ok "$img 一致"
  else
    printf '    \033[33m↻\033[0m %s 要换\n' "$img"
    need+=("$img")
  fi
done <<<"$remote"

if [ "$CHECK_ONLY" = 1 ]; then
  say "只自检，不动容器"
  exit 0
fi

if [ "${#need[@]}" -gt 0 ]; then
  say "从服务器搬 ${#need[@]} 个镜像（约 1MB/s，oj2-api 一个就要三四分钟）"
  t0=$(date +%s)
  "${PULL[@]}" save "${need[@]}" | gunzip | docker load
  ok "用了 $(($(date +%s) - t0)) 秒"
fi

# ---------------------------------------------------------------- 起栈
say "起栈"
"${COMPOSE[@]}" up -d --no-build

for _ in $(seq 1 40); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' oj-api 2>/dev/null)" = healthy ] && break
  sleep 3
done
[ "$(docker inspect -f '{{.State.Health.Status}}' oj-api 2>/dev/null)" = healthy ] \
  || { docker logs --tail 30 oj-api >&2; die "oj-api 两分钟内没变 healthy"; }
ok "oj-api healthy"

# ---------------------------------------------------------------- 冒烟
say "冒烟"
BASE=http://localhost:${WEB_PORT:-81}
code() { curl -s -o /dev/null -w '%{http_code}' "$BASE$1"; }

[ "$(code /)" = 200 ] || die "首页不是 200"
[ "$(code /api/site)" = 200 ] || die "/api/site 不是 200"
[ "$(code /api/admin/dashboard)" = 401 ] || die "未登录进后台不是 401"
total=$(curl -s "$BASE/api/problems" | sed -nE 's/.*"total": *([0-9]+).*/\1/p')
[ -n "$total" ] && [ "$total" -gt 0 ] || die "题目列表的 total 是「${total:-空}」—— 连错库了，立刻查 DATABASE_URL"
ok "首页、站点配置、后台 401、题目 $total 道"
[ "$(code '/iconify/noto.json?icons=owl')" = 200 ] || die "/iconify 取不到图标（oj-iconify 没起来，或 Caddyfile 没转）"
ok "图标"
[ "$(docker inspect -f '{{.State.Running}}' oj-data-analysis 2>/dev/null)" = true ] \
  || { docker logs --tail 30 oj-data-analysis >&2; die "oj-data-analysis 没在跑"; }
for _ in $(seq 1 20); do
  docker exec oj-api test -S /run/data-analysis/data-analysis.sock && break
  sleep 3
done
docker exec oj-api test -S /run/data-analysis/data-analysis.sock \
  || die "oj-api 里看不到数据分析的 socket（data-analysis-run 卷没挂上，或运行器没起来）"
ok "数据分析运行器"

say "完成"
