#!/bin/sh
# Downloads the soundings listed in SHA256SUMS from the archive of Iowa State University and checks them.
# Run: sh tools/soundings/download.sh [folder]. The default folder is tests/soundings; files that are there stay.
# If the server stays closed and the script ends early, run it again later: it goes on where it stopped.
# A file name is the station, the date and the hour in UTC.
set -eu
sums=$(cd "$(dirname "$0")" && pwd)/SHA256SUMS
folder=${1:-$(dirname "$0")/../../tests/soundings}
mkdir -p "$folder"
cd "$folder"

while read -r _ file; do
  [ -e "$file" ] && continue
  IFS=_ read -r station day hour <<END
${file%.csv}
END
  echo "$file"
  # The server refuses connections for ten minutes and more when requests come too fast, hence the pauses and the retries.
  curl -fsS --connect-timeout 15 --max-time 60 --retry 20 --retry-delay 60 --retry-all-errors -o "$file.part" \
    "https://mesonet.agron.iastate.edu/cgi-bin/request/raob.py?station=$station&sts=${day}T$hour:00:00Z&ets=${day}T$hour:30:00Z"
  mv "$file.part" "$file"
  sleep 20
done < "$sums"

shasum -a 256 -c "$sums"
