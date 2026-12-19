#!/usr/bin/env bash
# Runs inside the pinned MinIO image. Fail closed if its JSON format changes.
set -eu
fail() { echo "Wiki storage setup stopped: $1" >&2; exit 1; }
endpoint=http://storage:9000
for attempt in {1..30}; do
  mc alias set store "$endpoint" local-wiki "$PASSWORD" >/dev/null 2>&1 && break
  [[ $attempt != 30 ]] || fail "storage unavailable"
  sleep 1
done

# An error reading a user must never cause a password reset.
unassigned='{"status":"success","accessKey":"wiki-client","userStatus":"enabled"}'
assigned='{"status":"success","accessKey":"wiki-client","policyName":"wiki-objects","userStatus":"enabled"}'
authenticate() {
  mc alias set client "$endpoint" wiki-client "$KEY" >/dev/null 2>&1 || fail "client authentication"
}
if account=$(mc admin user info store wiki-client --json 2>&1); then
  [[ $account == "$unassigned" || $account == "$assigned" ]] || fail "unexpected client state"
  authenticate
else
  [[ $account == *'"Code":"XMinioAdminNoSuchUser"'* ]] || fail "client lookup"
  account=missing
fi

policy_json() {
  printf '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["s3:%s","s3:%s","s3:%s"],"Resource":["arn:aws:s3:::wiki/wiki/*"]}]}' "$@"
}
# MinIO returns the action set in arbitrary order. Accept exactly the six permutations.
matches_policy() {
  local first second third expected
  for first in DeleteObject GetObject PutObject; do
    for second in DeleteObject GetObject PutObject; do
      for third in DeleteObject GetObject PutObject; do
        [[ $first != "$second" && $first != "$third" && $second != "$third" ]] || continue
        expected=$(policy_json "$first" "$second" "$third")
        if [[ $policy == *'"Policy":'"$expected"',"CreateDate":'* ]]; then return 0; fi
      done
    done
  done
  return 1
}
if policy=$(mc admin policy info store wiki-objects --json 2>&1); then
  matches_policy || fail "unexpected policy"
else
  [[ $policy == *'"Code":"XMinioAdminNoSuchPolicy"'* ]] || fail "policy lookup"
  [[ $account != "$assigned" ]] || fail "missing assigned policy"
  policy=missing
fi
links=$(mc admin policy entities store --policy wiki-objects --json) || fail "policy assignments"
mapping=''
if [[ $account == "$assigned" ]]; then
  mapping=',"policyMappings":[{"policy":"wiki-objects","users":["wiki-client"],"groups":null}]'
fi
timestampPattern='^[0-9T:Z.+-]+$'
timestamp=${links#*'"timestamp":"'}
timestamp=${timestamp%%\"*}
printf -v expectedLinks '{"status":"success","result":{"timestamp":"%s"%s}}' "$timestamp" "$mapping"
[[ $timestamp =~ $timestampPattern && $links == "$expectedLinks" ]] || fail "unexpected assignments"

mc mb --ignore-existing store/wiki
if [[ $account == missing ]]; then
  mc admin user add store wiki-client "$KEY" >/dev/null
  authenticate
fi
if [[ $policy == missing ]]; then
  policy_json DeleteObject GetObject PutObject >/tmp/policy.json
  mc admin policy create store wiki-objects /tmp/policy.json
fi
if [[ $account != "$assigned" ]]; then
  mc admin policy attach store wiki-objects --user wiki-client
fi
