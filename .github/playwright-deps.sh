#!/usr/bin/env bash
# Installs the pinned browser system packages without Playwright's own `install-deps`: that runs a blanket
# `apt-get update`, which on the runner image also reaches third-party sources (packages.microsoft.com) and fails
# the job on a transient 403. Only Ubuntu's own source file is read here, a warm cache installs with no network,
# and the .debs stay in /var/cache/apt/archives so actions/cache can save them for the next run.
set -euo pipefail

mapfile -t packages < <(grep -v -e '^[[:space:]]*#' -e '^[[:space:]]*$' .github/playwright-deps.txt)

source_list=/etc/apt/sources.list.d/ubuntu.sources
[ -f "$source_list" ] || source_list=/etc/apt/sources.list
# `sourceparts=-` hides every file in sources.list.d, so no third-party list is ever fetched. The downloaded .debs are kept
# (`APT::Keep-Downloaded-Packages`, and the spelling apt's binary dispatcher reads), and `List-Cleanup=0` leaves the restored
# lists alone: both are what the cache saves and restores.
options=(-o "Dir::Etc::sourcelist=$source_list" -o "Dir::Etc::sourceparts=-" -o "Acquire::Retries=3" -o "APT::Get::List-Cleanup=0" -o "APT::Keep-Downloaded-Packages=true" -o "Binary::apt::APT::Keep-Downloaded-Packages=true")

# apt writes as root, and the cache is restored as the runner: both trees are handed back whatever happened above, so
# actions/cache's post-save never meets a root- or `_apt`-owned file. The partial trees and lock files go: apt recreates them.
cleanup() {
  local status=$?
  sudo rm -rf /var/cache/apt/archives/partial /var/lib/apt/lists/partial /var/cache/apt/archives/lock /var/lib/apt/lists/lock
  sudo chown -R "$(id -u):$(id -g)" /var/cache/apt/archives /var/lib/apt/lists
  return "$status"
}
trap cleanup EXIT

# A cache hit holds the lists and every .deb the first run downloaded: --no-download resolves against those alone, so a
# miss fails here at once and falls through to the one update the miss needs.
if ! sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends --no-download "${options[@]}" "${packages[@]}"; then
  # A miss (or a newer Ubuntu image): one update from Ubuntu's source alone, then install.
  sudo env DEBIAN_FRONTEND=noninteractive apt-get update "${options[@]}"
  sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${options[@]}" "${packages[@]}"
fi
