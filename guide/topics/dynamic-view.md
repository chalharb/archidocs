# Dynamic View

A Dynamic View shows one scenario as an ordered list of Steps. Each Step resolves to a Relationship that already exists in the Model.

## Steps

1. **Scenario.** The user describes a scenario ("a shopper checks out") or names an entry point.
2. **Trace.** Follow the path through the Model with `get_element`, `find_paths` and `get_view`, and through code where the Model is silent. Draft the Steps.
3. **Gaps.** When a Step has no Relationship to take, propose adding it with `upsert_relationship` (see `relationships`) and write it once the user agrees. Keep the Step.
4. **Write.** `upsert_view(project, id, definition, file?)`; a `definition` with `steps` is a Dynamic View.
5. **Finish** the edit loop; `get_view(id)` shows the resolved Steps.

## Definition

- `title`, optional `description`, `tags`, `folder` (where the viewer lists it: `Providers`, or `Providers/Sync` to nest).
- `participants`: optional; fixes the order of the lifelines. Otherwise they appear in order of first use. An Element and its own ancestor can't both take part.
- `steps`: a list of Steps `{from, to, relationship?, description?, note?, return?}` and fragments (below). Steps are numbered in document order, through every fragment.
  - **Call**: `from` the consumer `to` the provider, over a Relationship or a derived edge between them.
  - **Event**: `from` the Publisher `to` a Subscriber; resolves to the Subscriber's `via` subscription.
  - **Return**: `return: true` is the reply to a sync Relationship declared `to` → `from`. An async Relationship has no reply.
  - **Two-way**: over a bidirectional Relationship a Step goes either way, client to server or server to client, drawn solid with an open head. It has no reply, so `return: true` on it is an error.
  - `relationship` names the Relationship's id when several match the pair.

```yaml
views:
  dynamic:
    checkout:
      title: Checkout
      steps:
        - from: shopper
          to: web
          description: Places the order
        - from: web
          to: payments:payments-api
          description: Charges the card
        - from: web
          to: payments:payments-api
          return: true
          description: Payment confirmed
```

## Fragments

A fragment is a UML combined fragment: a frame around Steps that shows a branch, a loop or a parallel part of the scenario. Write it as a map in `steps` with the operator as its only key, holding operands that have their own `steps` (fragments nest).

- Multi-operand operators take a list of operands: `alt` (one branch runs), `par` (branches run at the same time), `strict` (branches in strict order), `seq` (branches in weak order).
- Single-operand operators take one operand: `opt` (optional), `loop` (repeats), `break` (leaves the enclosing fragment), `critical` (uninterrupted), `neg` (must never happen), `assert` (the only valid behavior), `ignore` and `consider` (which messages matter).
- An operand has an optional `when` (its guard, shown as `[cache hit]`) and `steps`. The last operand of an `alt` may be `else: true` instead of `when`: the case no other guard covers.
- Use fragments only for real branching or repetition. A plain linear scenario needs none.

```yaml
steps:
  - { from: web, to: api }
  - alt:
      - when: cache hit
        steps:
          - { from: api, to: cache }
      - else: true
        steps:
          - { from: api, to: db }
  - loop:
      when: each page
      steps:
        - { from: web, to: api }
```
