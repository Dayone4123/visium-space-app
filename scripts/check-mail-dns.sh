#!/bin/bash
# Проверка SPF / DKIM / DMARC для vizium-space.ru
set -euo pipefail
DOMAIN="${1:-vizium-space.ru}"

check() {
  local name="$1"
  local rec
  rec="$(dig +short "$name" TXT | tr -d '"' | tr '\n' ' ')"
  if [[ -z "$rec" ]]; then
    echo "MISSING  $name"
    return 1
  fi
  echo "OK       $name  $rec"
}

echo "NS: $(dig +short NS "$DOMAIN" | tr '\n' ' ')"
fail=0
check "$DOMAIN" || fail=1
check "_dmarc.$DOMAIN" || fail=1
# типичные селекторы Timeweb / Mail / свои
for sel in default mail tw1 google s1 s2; do
  if dig +short "${sel}._domainkey.$DOMAIN" TXT | grep -q .; then
    check "${sel}._domainkey.$DOMAIN" || true
  fi
done
if ! dig +short TXT "$DOMAIN" | grep -qi 'v=spf1'; then
  echo "NEED     SPF TXT на $DOMAIN: v=spf1 include:_spf.timeweb.ru ~all"
  echo "         (уточните include у SMTP-провайдера из панели Timeweb)"
  fail=1
fi
if ! dig +short TXT "_dmarc.$DOMAIN" | grep -qi 'v=dmarc1'; then
  echo "NEED     _dmarc.$DOMAIN TXT: v=DMARC1; p=quarantine; rua=mailto:support@$DOMAIN; adkim=s; aspf=s"
  fail=1
fi
exit $fail
