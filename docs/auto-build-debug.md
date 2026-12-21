# Auto Build debugging

Use the updated gateway and mod. Owner session cookie or `X-Password` required. Set `EW` to the gateway origin and `EW_PASSWORD` to its password.

```sh
ew_debug() { curl -fsS -H "X-Password: $EW_PASSWORD" "$EW/api/auto-build/debug?${1-}"; }
ew_debug | jq '{phase,status,player,cell,walk,planner,execution}'
ew_debug 'history=120&steps=20' | jq '.history[]'
ew_debug 'center=target&radius=4&probe=10,64,-5&inventory=1'
ew_debug 'planOffset=0&planLimit=500' | jq '.plan.cells[] | select(.matches == false)'
```

**GET /api/auto-build/debug** captures one client-thread snapshot. Positions use absolute `[x,y,z]`. Missing fields are inactive or unknown. Default output includes current target and world comparison, player motion and hit, planned route, walking path, blocked edges, climb and jump counters, placement state, supports, queue, failures and six events. Position lists preview up to 64 entries. Times use Unix milliseconds.

| Query | Result |
|---|---|
| `history=0..200` | Latest active ticks, oldest first. Rows contain `[time,position,velocity,ground,target,stand,walkKeys,phase,completed]`. Pause preserves history. |
| `steps=0..100` | Recent decision and progress events. |
| `center=player\|target\|x,y,z`, `radius=0..6` | Either enables a cube, default player and radius 2. `region.cells` rows contain `[x,y,z,actualIndex,expectedIndex]` into `region.palette`. Null means unloaded actual or unspecified plan. Omitted cells are air outside the plan. |
| `planOffset=0..500000`, `planLimit=0..500` | Either enables paging, default offset 0 and limit 100. Advance by returned count until `plan.size`. Active build snapshot, including only air selected for removal. `matches` is live, `verified` is builder bookkeeping. |
| `probe=x,y,z` | Loaded cell within 32 blocks. Dry-run search for a placement stance, mining view or exact air destination. Reports route, cost, visited nodes, exit risk, overlap and available hits. A direct hit can already exist when no alternate stance is reachable. |
| `inventory=1` | Occupied slots as `[slot,itemId,count,damage]`. |

Use history before probing. One outstanding snapshot per client. Back off on 429 or 504. Probes run a fresh search and send no inputs.

**POST /api/action** changes the live build through normal controls.

```sh
ew_control() { curl -fsS -H "X-Password: $EW_PASSWORD" -H 'Content-Type: application/json' \
  -d "{\"action\":\"auto-build\",\"operation\":\"$1\"}" "$EW/api/action" | jq '{ok,error}'; }
ew_control pause
```

While paused on a schematic target, `retry-target` clears movement failures and keeps the target. `replan` defers it and discards the route. Both leave the build paused. `step` runs through the next completed schematic position, including necessary walking, supports, mining and configured supply actions. `resume` continues normally. Inspect the snapshot after each command.
