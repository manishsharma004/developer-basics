import { LAB_LIB_OPTIONS, type LabLibId, type LabLibs } from './labMachine.ts'

/** apk names installed only when that checkbox is on. */
const LIB_PACKAGES: Record<LabLibId, readonly string[]> = {
  vim: ['vim'],
  python: ['python3'],
  sqlite: ['sqlite'],
  postgres: ['postgresql18', 'postgresql18-client'],
  valkey: ['valkey'],
  node: ['nodejs'],
  bun: ['unzip'],
  podman: [
    'podman',
    'podman-docker',
    'iptables',
    'ip6tables',
    'fuse-overlayfs',
    'slirp4netns',
    'ca-certificates',
  ],
}

function selectedPackages(libs: LabLibs): string[] {
  const packages: string[] = []
  for (const option of LAB_LIB_OPTIONS) {
    if (libs[option.id]) packages.push(...LIB_PACKAGES[option.id])
  }
  return packages
}

function libStamp(libs: LabLibs): string {
  return LAB_LIB_OPTIONS.filter((option) => libs[option.id])
    .map((option) => option.id)
    .join(',')
}

/**
 * Base shell is bash, git, zsh, tree, and fastfetch, plus neofetch and Oh My Zsh.
 * vim, Python, Podman, Node, Bun, and the databases are installed on a later boot
 * when their checkbox is on. Each set is stamped so a new checkbox installs only
 * what was missing.
 */
export function buildLabSetupScript(libs: LabLibs): string {
  const packages = selectedPackages(libs)
  const stamp = libStamp(libs)
  const installLibs = packages.length
    ? `
  apk update
  apk add --no-cache ${packages.join(' ')}`
    : ''
  const installBun = libs.bun
    ? `
  if [ ! -x /usr/local/bin/bun ]; then
    wget -q -O /tmp/bun.zip http://lab.local/distros/bun-linux-aarch64-musl.zip
    rm -rf /tmp/bun-extract
    unzip -q -o /tmp/bun.zip -d /tmp/bun-extract
    rm -f /tmp/bun.zip
    bunbin=$(find /tmp/bun-extract -type f -name bun | head -n 1)
    mv "$bunbin" /usr/local/bin/bun
    chmod 755 /usr/local/bin/bun
    rm -rf /tmp/bun-extract
  fi`
    : ''
  const startPostgres = libs.postgres
    ? `
  for b in postgres initdb pg_ctl pg_isready createdb dropdb; do
    if [ -x /usr/libexec/postgresql18/$b ]; then
      ln -sfn /usr/libexec/postgresql18/$b /usr/local/bin/$b
    fi
  done
  cat > /usr/local/bin/pg-start << 'PG'
#!/bin/sh
set -e
PG=/usr/libexec/postgresql18
D=/var/lib/postgresql/data
install -d -o postgres -g postgres "$D" /var/lib/postgresql /run/postgresql
if [ ! -f "$D/PG_VERSION" ]; then
  su postgres -s /bin/sh -c "$PG/initdb -D $D --username=postgres --auth=trust"
fi
if su postgres -s /bin/sh -c "$PG/pg_isready -q"; then
  echo "PostgreSQL is already running. Connect with: psql -U postgres"
  exit 0
fi
su postgres -s /bin/sh -c "$PG/pg_ctl -D $D -l /var/lib/postgresql/postgres.log start"
echo "PostgreSQL is running on 127.0.0.1:5432. Connect with: psql -U postgres"
PG
  cat > /usr/local/bin/pg-stop << 'PG'
#!/bin/sh
su postgres -s /bin/sh -c "/usr/libexec/postgresql18/pg_ctl -D /var/lib/postgresql/data stop"
PG
  chmod 755 /usr/local/bin/pg-start /usr/local/bin/pg-stop
  /usr/local/bin/pg-start
`
    : ''
  const startValkey = libs.valkey
    ? `
  cat > /usr/local/bin/valkey-start << 'VK'
#!/bin/sh
set -e
if pidof valkey-server >/dev/null 2>&1; then
  echo "Valkey is already running on 127.0.0.1:6379. Connect with: valkey-cli"
  exit 0
fi
mkdir -p /var/lib/valkey
valkey-server --daemonize yes --dir /var/lib/valkey --bind 127.0.0.1
echo "Valkey is running on 127.0.0.1:6379. Connect with: valkey-cli"
VK
  chmod 755 /usr/local/bin/valkey-start
  /usr/local/bin/valkey-start
`
    : ''
  const installPodman = libs.podman
    ? `
  mkdir -p /etc/containers /var/lib/containers
  if ! podman image exists alpine:local >/dev/null 2>&1; then
    wget -q -O /tmp/alpine-minirootfs.tar.gz http://lab.local/distros/alpine-minirootfs.tar.gz
    podman import /tmp/alpine-minirootfs.tar.gz alpine:local
    rm -f /tmp/alpine-minirootfs.tar.gz
  fi`
    : ''
  // This kernel has no netfilter and no bpf. Netavark's iptables rules fail
  // on the FORWARD chain, and crun's cgroup device filter calls bpf.
  const configurePodman = libs.podman
    ? `
mkdir -p /etc/containers
: > /etc/containers/nodocker
cat > /etc/containers/containers.conf << 'EOF'
[containers]
cgroups = "disabled"
[network]
firewall_driver = "none"
[engine]
cgroup_manager = "cgroupfs"
events_logger = "file"
EOF
`
    : ''

  return `
set -eu
if ! touch /etc/.lab-rw 2>/dev/null; then
  echo "The Alpine root is read-only. This page is still using an old distro image. Reload so the current image is fetched." >&2
  exit 1
fi
rm -f /etc/.lab-rw
mkdir -p /home/lab /var/lab /opt/lab /usr/local/bin /tmp
printf '%s\\n' \\
  'http://dl-cdn.alpinelinux.org/alpine/v3.24/main' \\
  'http://dl-cdn.alpinelinux.org/alpine/v3.24/community' \\
  > /etc/apk/repositories
if [ ! -f /var/lab/base-v3 ]; then
  rm -rf /var/cache/apk /tmp/*
  mkdir -p /var/cache/apk /tmp
  apk update
  apk add --no-cache bash curl git zsh tree fastfetch
  wget -q -O /usr/local/bin/neofetch http://lab.local/distros/neofetch
  wget -q -O /usr/local/bin/screenfetch http://lab.local/distros/screenfetch
  chmod 755 /usr/local/bin/neofetch /usr/local/bin/screenfetch
  if [ ! -d /root/.oh-my-zsh ]; then
    wget -q -O /tmp/ohmyzsh.tar.gz http://lab.local/distros/ohmyzsh.tar.gz
    rm -rf /tmp/ohmyzsh-master
    tar -C /tmp -xzf /tmp/ohmyzsh.tar.gz
    mv /tmp/ohmyzsh-master /root/.oh-my-zsh
    rm -f /tmp/ohmyzsh.tar.gz
  fi
  cat > /root/.zshrc << 'ZSHRC'
# lab-history
HISTFILE=/root/.zsh_history
HISTSIZE=5000
SAVEHIST=5000
if [ ! -f "$HISTFILE" ]; then
  : > "$HISTFILE"
fi
export ZSH=/root/.oh-my-zsh
ZSH_THEME="robbyrussell"
plugins=(git)
source "$ZSH/oh-my-zsh.sh"
unsetopt SHARE_HISTORY
ZSHRC
  rm -rf /var/cache/apk/*
  : > /var/lab/base-v3
fi
if [ "$(cat /var/lab/libs-v3 2>/dev/null || true)" != ${JSON.stringify(stamp)} ]; then
  rm -rf /var/cache/apk /tmp/*
  mkdir -p /var/cache/apk /tmp${installLibs}${installBun}${installPodman}
  rm -rf /var/cache/apk /tmp/*
  printf '%s\\n' ${JSON.stringify(stamp)} > /var/lab/libs-v3
fi${configurePodman}${startPostgres}${startValkey}
if [ -f /root/.zshrc ] && ! grep -q 'lab-history' /root/.zshrc; then
  cat > /root/.zshrc << 'ZSHRC'
# lab-history
HISTFILE=/root/.zsh_history
HISTSIZE=5000
SAVEHIST=5000
if [ ! -f "$HISTFILE" ]; then
  : > "$HISTFILE"
fi
export ZSH=/root/.oh-my-zsh
ZSH_THEME="robbyrussell"
plugins=(git)
source "$ZSH/oh-my-zsh.sh"
unsetopt SHARE_HISTORY
ZSHRC
fi
if [ ! -f /root/.zsh_history ] || ! zsh -f -c 'fc -R /root/.zsh_history' >/dev/null 2>&1; then
  rm -f /root/.zsh_history
  : > /root/.zsh_history
  chmod 600 /root/.zsh_history
fi
mkdir -p /data
chmod 1777 /data || true
printf '%s\\n' '#!/bin/sh' 'exec sh /opt/lab/kubectl.sh "$@"' > /usr/local/bin/kubectl
printf '%s\\n' '#!/bin/sh' 'exec sh /opt/lab/compose.sh "$@"' > /usr/local/bin/compose
chmod 755 /usr/local/bin/kubectl /usr/local/bin/compose
# /home/lab is a real directory. A 9p mount there cannot hold a Git repo.
if [ ! -f /home/lab/Dockerfile ]; then
  mkdir -p /home/lab/src
  cp /opt/lab/sample/Dockerfile /opt/lab/sample/package.json /opt/lab/sample/README.md /home/lab/
  cp /opt/lab/sample/src/app.js /home/lab/src/app.js
fi
if [ ! -f /home/lab/pipes/app.log ]; then
  mkdir -p /home/lab/pipes
  cat > /home/lab/pipes/app.log << 'EOF'
2024-01-01 INFO start
2024-01-01 ERROR disk full
2024-01-01 INFO retry
2024-01-01 ERROR disk full
2024-01-01 WARN slow query
2024-01-01 ERROR timeout
2024-01-01 INFO ok
EOF
fi
if [ ! -f /home/dev/projects/webapp/src/app.py ]; then
  mkdir -p /home/dev/projects/webapp/src /home/dev/notes /home/dev/.config
  printf '%s\\n' '# lab' > /home/dev/README.md
  printf '%s\\n' 'print("hello")' > /home/dev/projects/webapp/src/app.py
  printf '%s\\n' 'buy milk' > /home/dev/notes/todo.txt
  printf '%s\\n' '{ "theme": "midnight" }' > /home/dev/.config/settings.json
fi
if [ ! -d /home/lab/repo/.git ]; then
  mkdir -p /home/lab/repo
  git -C /home/lab/repo init -b main
  git -C /home/lab/repo config user.email dev@example.com
  git -C /home/lab/repo config user.name Dev
  printf '%s\\n' '# notes' > /home/lab/repo/README.md
  git -C /home/lab/repo add README.md
  git -C /home/lab/repo commit -m 'initial commit'
fi
`
}
