#!/usr/bin/env bash
set -euo pipefail

script_dir=$(dirname "$0")
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# kubectl double: only the expected staging resources are available. Apply the
# status patch only if its preconditions match the API's current Rollout.
kubectl() {
  [[ $1 == --namespace=portal-interno && $2 == --request-timeout=15s ]] || exit 90
  shift 2
  case "$1 $2 $3" in
    'get rollouts.argoproj.io portal-interno') jq '.rollout' "$fixture" ;;
    'get replicasets.apps portal-interno-6b59c4') jq '.stable' "$fixture" ;;
    'get replicasets.apps portal-interno-7fb68f') jq '.preview' "$fixture" ;;
    'get service portal-interno') jq '.activeService' "$fixture" ;;
    'get service portal-interno-preview') jq '.previewService' "$fixture" ;;
    'get pods -l')
      [[ $4 == 'rollouts-pod-template-hash=7fb68f' ]] || exit 91
      jq '.pods' "$fixture" ;;
    'get endpointslices.discovery.k8s.io -l')
      [[ $4 == 'kubernetes.io/service-name=portal-interno-preview' ]] || exit 92
      if [[ -e $slices_read ]]; then
        jq -e '.slicesAfterFirstRead // .slices' "$fixture"
      else
        : > "$slices_read"
        jq -e '.slices' "$fixture"
      fi
      ;;
    'patch rollouts.argoproj.io portal-interno')
      [[ $4 == --subresource=status && $5 == --type=json && $6 == -p ]] || exit 93
      printf '%s\n' "$7" >> "$patches"
      jq -e --argjson patch "$7" '
        .rollout as $rollout
        | (.race // $rollout) as $current
        | $patch == [
            {op:"test", path:"/metadata/resourceVersion", value:$current.metadata.resourceVersion},
            {op:"test", path:"/status/currentPodHash", value:$current.status.currentPodHash},
            {op:"remove", path:"/status/pauseConditions"}
          ]
        and $current.status.pauseConditions != null
      ' "$fixture" >/dev/null || return 1
      jq '.rollout.status |= (.phase = "Healthy" | .stableRS = .currentPodHash
        | .blueGreen.activeSelector = .currentPodHash | del(.pauseConditions))' "$fixture" > "$fixture.next"
      mv "$fixture.next" "$fixture"
      ;;
    *) exit 94 ;;
  esac
}
export -f kubectl

export fixture="$tmp/input.json" patches="$tmp/patches.jsonl" slices_read="$tmp/slices-read"
export GITHUB_REPOSITORY=prefeitura-rio/portal-interno GITHUB_REF=refs/heads/main GITHUB_EVENT_NAME=workflow_dispatch
base="$tmp/base.json"
image="ghcr.io/example/app:commit@sha256:$(printf '%064d' 1)"
other_image="ghcr.io/example/app:other@sha256:$(printf '%064d' 2)"
jq -n --arg image "$image" '
  def owner($api; $kind; $name; $uid): [{apiVersion:$api, kind:$kind, name:$name, uid:$uid, controller:true}];
  def labels($hash): {app:"portal-interno", "rollouts-pod-template-hash":$hash};
  def rs($hash; $uid):
    {metadata:{name:("portal-interno-" + $hash), uid:$uid, labels:labels($hash),
      ownerReferences:owner("argoproj.io/v1alpha1"; "Rollout"; "portal-interno"; "rollout-id")},
     spec:{template:{metadata:{labels:labels($hash)}, spec:{
       containers:[{name:"portal-interno", image:$image}], initContainers:[{name:"setup", image:$image}]}}}};
  ({"reloader.stakater.com/last-reloaded-from":"{\"type\":\"CONFIGMAP\",\"name\":\"example-config\"}"}) as $annotations
  | {
    rollout: {metadata:{name:"portal-interno", uid:"rollout-id", generation:5, resourceVersion:"64"},
      spec:{strategy:{blueGreen:{autoPromotionEnabled:false, activeService:"portal-interno", previewService:"portal-interno-preview"}},
        template:{metadata:{annotations:$annotations}, spec:{
          containers:[{name:"portal-interno", image:$image}], initContainers:[{name:"setup", image:$image}]}}},
      status:{phase:"Paused", observedGeneration:"5", currentPodHash:"7fb68f", stableRS:"6b59c4", controllerPause:true,
        blueGreen:{activeSelector:"6b59c4", previewSelector:"7fb68f"}, pauseConditions:[{reason:"BlueGreenPause", startTime:"2026-01-01T00:00:00Z"}]}},
    stable: rs("6b59c4"; "stable-id"),
    preview: (rs("7fb68f"; "preview-id") | .spec.template.metadata.annotations = $annotations),
    activeService:{metadata:{name:"portal-interno", uid:"active-service-id"}, spec:{selector:labels("6b59c4")}},
    previewService:{metadata:{name:"portal-interno-preview", uid:"preview-service-id"}, spec:{selector:labels("7fb68f")}},
    pods:{items:[{metadata:{name:"preview-pod", uid:"preview-pod-id", labels:labels("7fb68f"),
      ownerReferences:owner("apps/v1"; "ReplicaSet"; "portal-interno-7fb68f"; "preview-id")},
      status:{conditions:[{type:"Ready", status:"True"}]}}]},
    slices:{items:[{metadata:{ownerReferences:owner("v1"; "Service"; "portal-interno-preview"; "preview-service-id")},
      endpoints:[{addresses:["192.0.2.10"],conditions:{ready:true, terminating:false},
        targetRef:{kind:"Pod", namespace:"portal-interno", name:"preview-pod", uid:"preview-pod-id"}}]}]}
  }
' > "$base"

prepare() {
  jq --arg image "$image" --arg other_image "$other_image" "$1" "$base" > "$fixture"
  : > "$patches"
  rm -f "$slices_read"
}

refuses() {
  local scenario=$1 filter=$2
  prepare "$filter"
  if bash "$script_dir/staging-bluegreen.sh" reload 7fb68f; then
    printf 'FAIL: %s was accepted\n' "$scenario" >&2
    exit 1
  fi
  [[ ! -s $patches ]] || { printf 'FAIL: %s attempted to promote\n' "$scenario" >&2; exit 1; }
  printf 'PASS: %s\n' "$scenario"
}

prepare '.'
bash "$script_dir/staging-bluegreen.sh" reload 7fb68f
[[ $(wc -l < "$patches") == 1 ]]
jq -e '.rollout.status.stableRS == "7fb68f"' "$fixture" >/dev/null
printf 'PASS: ready annotation-only reload\n'

if bash "$script_dir/staging-bluegreen.sh" reload 7fb68f; then
  printf 'FAIL: already-promoted dispatch was accepted\n' >&2
  exit 1
fi
[[ $(wc -l < "$patches") == 1 ]]
printf 'PASS: replay does not patch again\n'

refuses 'missing digest in both revisions' '(.stable, .preview).spec.template.spec.containers[0].image = "ghcr.io/example/app:commit"'
refuses 'different digest in init container' '.preview.spec.template.spec.initContainers[0].image = $other_image'
refuses 'live Rollout declares another image' '.rollout.spec.template.spec.containers[0].image = $other_image'
refuses 'changed environment' '.preview.spec.template.spec.containers[0].env = [{name:"EXAMPLE", value:"changed"}]'
refuses 'changed annotation outside Reloader' '.preview.spec.template.metadata.annotations.example = "changed"'
refuses 'unchanged reload annotation' '.stable.spec.template.metadata.annotations = .preview.spec.template.metadata.annotations'
refuses 'missing reload marker' 'del((.rollout, .preview).spec.template.metadata.annotations)'
refuses 'foreign stable ReplicaSet' '.stable.metadata.ownerReferences[0].uid = "foreign-rollout"'
refuses 'foreign preview ReplicaSet' '.preview.metadata.ownerReferences[0].controller = false'
refuses 'preview changed before validation' '.rollout.status.currentPodHash = "564f8b"'
refuses 'unobserved Rollout generation' '.rollout.metadata.generation += 1'
refuses 'paused for a reason other than BlueGreen' '.rollout.status.pauseConditions[0].reason = "InconclusiveAnalysis"'
refuses 'preview Service still points at stable' '.previewService.spec.selector["rollouts-pod-template-hash"] = "6b59c4"'
refuses 'no ready endpoints' '.slices.items[0].endpoints[0].conditions.ready = false'
refuses 'endpoint disappears after first readiness check' \
  '.slicesAfterFirstRead = (.slices | .items[0].endpoints = [])'
refuses 'stale ready endpoint' '.slices.items[0].endpoints[0].targetRef.uid = "old-pod-id"'
refuses 'ready endpoint from wrong ReplicaSet' '.pods.items[0].metadata.ownerReferences[0].uid = "stable-id"'
refuses 'unavailable dependency' 'del(.slices)'

prepare '.'
if bash "$script_dir/staging-bluegreen.sh" reload $'7fb68f\n--namespace=other'; then
  printf 'FAIL: malformed hash was accepted\n' >&2
  exit 1
fi
[[ ! -s $patches ]]
printf 'PASS: malformed hash fails closed\n'

refuses_context() {
  local context=$1
  prepare '.'
  if env "$context" bash "$script_dir/staging-bluegreen.sh" reload 7fb68f; then
    printf 'FAIL: wrong dispatch context was accepted\n' >&2
    exit 1
  fi
  [[ ! -e $slices_read && ! -s $patches ]]
  printf 'PASS: dispatch refused with %s\n' "$context"
}
refuses_context GITHUB_REF=refs/tags/main
refuses_context GITHUB_REF=refs/heads/topic
refuses_context GITHUB_REPOSITORY=example/portal-interno
refuses_context GITHUB_EVENT_NAME=push

rejects_race() {
  local scenario=$1 filter=$2
  prepare "$filter"
  if bash "$script_dir/staging-bluegreen.sh" reload 7fb68f; then
    printf 'FAIL: %s was accepted\n' "$scenario" >&2
    exit 1
  fi
  [[ $(wc -l < "$patches") == 1 ]]
  jq -e '.rollout.status.stableRS == "6b59c4"' "$fixture" >/dev/null
  printf 'PASS: %s; no retry or abort\n' "$scenario"
}

rejects_race 'API rejects a preview replaced at promotion' \
  '.race = (.rollout | .metadata.resourceVersion = "65" | .status.currentPodHash = "564f8b")'
rejects_race 'API rejects a concurrent spec edit not yet observed by Argo' \
  '.race = (.rollout | .metadata.resourceVersion = "65" | .metadata.generation += 1)'

prepare '(.rollout, .preview).spec.template.spec.containers[0].image = $other_image'
bash "$script_dir/staging-bluegreen.sh" deploy "$other_image"
jq -e '.rollout.status.stableRS == "7fb68f"' "$fixture" >/dev/null
printf 'PASS: normal deploy can promote its new image\n'

prepare '(.rollout, .preview).spec.template.spec.containers[0].image = $other_image
  | .race = (.rollout | .metadata.resourceVersion = "65" | .status.currentPodHash = "564f8b")'
if bash "$script_dir/staging-bluegreen.sh" deploy "$other_image"; then
  printf 'FAIL: deploy accepted a replacement preview\n' >&2
  exit 1
fi
[[ $(wc -l < "$patches") == 1 ]]
jq -e '.rollout.status.stableRS == "6b59c4"' "$fixture" >/dev/null
printf 'PASS: deploy rejects a competing revision without aborting\n'
