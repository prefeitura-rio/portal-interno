#!/usr/bin/env bash
set -euo pipefail

readonly rollout=portal-interno preview_service=portal-interno-preview
readonly hash_label=rollouts-pod-template-hash reload_annotation=reloader.stakater.com/last-reloaded-from
readonly retry=75

fail() {
  printf 'BlueGreen: %s\n' "$1" >&2
  exit 1
}

get() {
  kubectl --namespace=portal-interno --request-timeout=15s get "$@" -o json
}

valid_hash() {
  [[ $1 =~ ^[a-z0-9]{1,10}$ ]]
}

owned_replicaset() {
  local hash=$1 rs
  rs=$(get replicasets.apps "$rollout-$hash") || fail 'Could not read ReplicaSet'
  jq -e --arg name "$rollout" --arg uid "$rollout_uid" --arg hash_key "$hash_label" --arg hash "$hash" '
    .metadata.name == ($name + "-" + $hash)
    and (.metadata.uid | type == "string" and length > 0)
    and .metadata.deletionTimestamp == null
    and .metadata.labels[$hash_key] == $hash
    and .spec.template.metadata.labels[$hash_key] == $hash
    and any(.metadata.ownerReferences[]?;
      .controller == true and .apiVersion == "argoproj.io/v1alpha1"
      and .kind == "Rollout" and .name == $name and .uid == $uid)
  ' <<< "$rs" >/dev/null || fail 'ReplicaSet is not controlled by the expected Rollout'
  printf '%s\n' "$rs"
}

check_reload_template() {
  local stable=$1 preview=$2
  jq -en --arg hash_key "$hash_label" --arg annotation "$reload_annotation" \
    --argjson stable "$stable" --argjson preview "$preview" --argjson snapshot "$snapshot" '
      def pinned:
        (.spec.containers | type == "array" and length > 0)
        and all(.spec.containers[], .spec.initContainers[]?, .spec.ephemeralContainers[]?;
          .image | type == "string" and test("^[^@[:space:]]+@sha256:[a-f0-9]{64}\\z"));
      def normalized:
        del(.metadata.labels[$hash_key], .metadata.annotations[$annotation])
        | if .metadata.annotations == {} then del(.metadata.annotations) else . end;
      def images:
        [.spec.containers, (.spec.initContainers // []), (.spec.ephemeralContainers // [])]
        | map(map({name, image}));
      $stable.spec.template as $before | $preview.spec.template as $after
      | $after.metadata.annotations[$annotation] as $marker
      | ($marker | type == "string" and length > 0)
        and $before.metadata.annotations[$annotation] != $marker
        and $snapshot.spec.template.metadata.annotations[$annotation] == $marker
        and ($before | pinned) and ($after | pinned)
        and ($snapshot.spec.template | images) == ($after | images)
        and ($before | normalized) == ($after | normalized)
  ' >/dev/null 2>&1 || fail 'Preview is not an annotation-only reload with identical pinned images'
}

preview_ready() {
  local rs=$1 service pods slices
  service=$(get service "$preview_service") || fail 'Could not read preview Service'
  pods=$(get pods -l "$hash_label=$candidate") || fail 'Could not read preview Pods'
  slices=$(get endpointslices.discovery.k8s.io -l "kubernetes.io/service-name=$preview_service") || fail 'Could not read preview EndpointSlices'
  jq -en --arg hash_key "$hash_label" --arg hash "$candidate" --arg ns portal-interno \
    --argjson rs "$rs" --argjson service "$service" --argjson pods "$pods" --argjson slices "$slices" '
      def owned_by($api; $kind; $owner):
        any(.metadata.ownerReferences[]?; .controller == true and .apiVersion == $api
          and .kind == $kind and .name == $owner.metadata.name and .uid == $owner.metadata.uid);
      def ready_endpoints:
        .endpoints[]? | select(.conditions.ready == true and .conditions.terminating != true);
      [$slices.items[] | ready_endpoints] as $endpoints
      | $service.spec.selector[$hash_key] == $hash and $service.spec.publishNotReadyAddresses != true
        and ($service.metadata.uid | type == "string" and length > 0)
        and ($endpoints | length > 0)
        and all($slices.items[] | select(any(ready_endpoints; true)); owned_by("v1"; "Service"; $service))
        and all($endpoints[];
          (.addresses | length > 0) and
          (.targetRef as $target | $target.kind == "Pod" and $target.namespace == $ns
            and any($pods.items[]; .metadata.labels as $labels
              | .metadata.name == $target.name and .metadata.uid == $target.uid
              and .metadata.deletionTimestamp == null and .metadata.labels[$hash_key] == $hash
              and all($service.spec.selector | to_entries[]; $labels[.key] == .value)
              and owned_by("apps/v1"; "ReplicaSet"; $rs)
              and any(.status.conditions[]?; .type == "Ready" and .status == "True"))))
  ' >/dev/null 2>&1
}

try_promote() {
  local snapshot current uid stable_hash stable preview active patch
  snapshot=$(get rollouts.argoproj.io "$rollout") || fail 'Could not read Rollout'
  jq -e --arg name "$rollout" --arg preview "$preview_service" '
    .metadata.deletionTimestamp == null and .spec.workloadRef == null
    and .spec.strategy.blueGreen.activeService == $name
    and .spec.strategy.blueGreen.previewService == $preview
    and .spec.strategy.blueGreen.autoPromotionEnabled == false
  ' <<< "$snapshot" >/dev/null || fail 'Expected the staging BlueGreen strategy with manual promotion'

  if [[ $mode == deploy ]]; then
    jq -e --arg name "$rollout" --arg image "$expected" '
      any(.spec.template.spec.containers[]; .name == $name and .image == $image)
    ' <<< "$snapshot" >/dev/null || return "$retry"
  fi
  current=$(jq -r '.status.currentPodHash // empty' <<< "$snapshot") || fail 'Invalid Rollout status'
  [[ -z $candidate || $candidate == "$current" ]] || fail 'The requested preview is no longer current'
  jq -e '.status.observedGeneration == (.metadata.generation | tostring)' <<< "$snapshot" >/dev/null || return "$retry"
  valid_hash "$current" || fail 'Invalid current preview hash'
  candidate=$current
  uid=$(jq -er '.metadata.uid | select(type == "string" and length > 0)' <<< "$snapshot") || fail 'Missing Rollout UID'
  [[ -z $rollout_uid || $rollout_uid == "$uid" ]] || fail 'The Rollout was replaced'
  rollout_uid=$uid

  jq -e '.status.abort != true and .status.promoteFull != true and .spec.paused != true and .status.phase != "Degraded"' \
    <<< "$snapshot" >/dev/null || fail 'Rollout is aborted, degraded, manually paused or being fully promoted'
  if jq -e --arg hash "$candidate" '
    .status.phase == "Healthy" and .status.stableRS == $hash and .status.blueGreen.activeSelector == $hash
  ' <<< "$snapshot" >/dev/null; then
    [[ $mode == deploy ]] || fail 'The preview is already active; nothing to promote'
    return 0
  fi

  jq -e --arg hash "$candidate" '
    .status.phase == "Paused" and .status.controllerPause == true
    and (.status.pauseConditions // [] | map(.reason)) == ["BlueGreenPause"]
    and .status.blueGreen.previewSelector == $hash and .status.blueGreen.activeSelector != $hash
  ' <<< "$snapshot" >/dev/null || return "$retry"
  preview=$(owned_replicaset "$candidate") || exit 1
  if [[ $mode == reload ]]; then
    stable_hash=$(jq -r '.status.stableRS // empty' <<< "$snapshot") || fail 'Invalid stable revision'
    valid_hash "$stable_hash" && [[ $stable_hash != "$candidate" ]] || fail 'Missing distinct stable revision'
    jq -e --arg hash "$stable_hash" '.status.blueGreen.activeSelector == $hash' \
      <<< "$snapshot" >/dev/null || fail 'Rollout does not report the stable ReplicaSet as active'
    active=$(get service "$rollout") || fail 'Could not read active Service'
    jq -e --arg hash_key "$hash_label" --arg hash "$stable_hash" '.spec.selector[$hash_key] == $hash' \
      <<< "$active" >/dev/null || fail 'Active Service does not select the stable ReplicaSet'
    stable=$(owned_replicaset "$stable_hash") || exit 1
    check_reload_template "$stable" "$preview"
  else
    jq -e --arg name "$rollout" --arg image "$expected" '
      any(.spec.template.spec.containers[]; .name == $name and .image == $image)
    ' <<< "$preview" >/dev/null || fail 'Preview does not have the expected deploy image'
  fi
  preview_ready "$preview" || return "$retry"

  # Resume the controller's BlueGreen pause (not --full) only if Argo's
  # revision is unchanged. Argo also checks RS availability before switching traffic.
  patch=$(jq -ec --arg hash "$candidate" '
    .metadata.resourceVersion | select(type == "string" and length > 0) | [
      {op:"test", path:"/metadata/resourceVersion", value:.},
      {op:"test", path:"/status/currentPodHash", value:$hash},
      {op:"remove", path:"/status/pauseConditions"}
    ]
  ' <<< "$snapshot") || fail 'Missing Rollout resourceVersion'
  # EndpointSlices are separate API objects, so recheck them just before the CAS.
  preview_ready "$preview" || fail 'Preview lost readiness before promotion'
  kubectl --namespace=portal-interno --request-timeout=15s patch rollouts.argoproj.io "$rollout" \
    --subresource=status --type=json -p "$patch" >/dev/null 2>&1 \
    || fail 'Conditional promotion rejected or unconfirmed; not retrying or aborting'
}

wait_for_active() {
  local deadline=$((SECONDS + 300)) state
  while (( SECONDS < deadline )); do
    state=$(get rollouts.argoproj.io "$rollout") || fail 'Could not verify promotion'
    jq -e --arg hash "$candidate" --arg uid "$rollout_uid" '
      .metadata.uid == $uid and .status.currentPodHash == $hash
      and .status.abort != true and .status.phase != "Degraded"
    ' <<< "$state" >/dev/null || fail 'Promoted revision was replaced, aborted or degraded'
    if jq -e --arg hash "$candidate" '
      .status.observedGeneration == (.metadata.generation | tostring)
      and .status.phase == "Healthy" and .status.stableRS == $hash
      and .status.blueGreen.activeSelector == $hash
    ' <<< "$state" >/dev/null; then
      printf 'BlueGreen: revision %s is Healthy and active\n' "$candidate"
      return 0
    fi
    sleep 5
  done
  fail 'Expected revision did not become Healthy and active in time'
}

[[ $# == 2 ]] || fail 'Usage: staging-bluegreen.sh reload HASH | deploy IMAGE'
readonly mode=$1 expected=$2
candidate= rollout_uid=
case $mode in
  reload)
    [[ ${GITHUB_EVENT_NAME:-} == workflow_dispatch && ${GITHUB_REF:-} == refs/heads/main \
      && ${GITHUB_REPOSITORY:-} == prefeitura-rio/portal-interno ]] || fail 'Reload requires the staging dispatch from main'
    valid_hash "$expected" || fail 'Invalid preview hash'
    candidate=$expected
    ;;
  deploy) [[ -n $expected ]] || fail 'Missing deploy image' ;;
  *) fail 'Unknown promotion mode' ;;
esac

deadline=$((SECONDS + 600))
while (( SECONDS < deadline )); do
  if try_promote; then
    wait_for_active
    exit 0
  fi
  [[ $mode == deploy ]] || fail 'Requested preview is not ready for BlueGreen promotion'
  sleep 5
done
fail 'Timed out waiting for the deploy preview'
