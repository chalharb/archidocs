# Deployments

A **Deployment Target** is where Services run (a region, a network in it, a cluster, a platform); Targets nest to any depth, have their own Owner, and are not Elements. A **Deployment** is one Service in one Environment on one Target, named by that triple, and is the only place a URL lives.

## Steps

1. **Environment.** `list_environments`. Environments are defined once in `workspace.yaml`; add a missing one with `upsert_environment(id, fields: {name})` only after the user confirms it, because every Project shares it.
2. **Targets.** `upsert_target(project, id, fields, parent?, file?)`:
   - `fields`: `name`, `category` and `kind` (all required), `address` (a network Target's CIDR, such as `10.0.0.0/16`; no other category), `connections` (a network Target's links to other network Targets, `[{to, kind, description?}]`; `kind` is free text such as `peering`, `hub`, `private-link`, `vpn`, `dedicated`; the Networking View draws each as a line with no arrowhead, labeled with its kind; no other category), `description`, `owner`, `tags`, `links`.
   - `category` is `location` (a region or zone), `network` (a network or subnet) or `hosting` (a plan, cluster or node pool). A `location` nests only in a `location`; a `network` in a `location` or `network`; a `hosting` Target in a `location`, `hosting` or `network` Target.
   - A `hosting` Target, and no other, may have `size` (such as `P1v3`), `os` and `scaling` (a whole number, or `{min, max, rules?}` for an autoscale range). Scaling at the Target applies to every Deployment on it. A Deployment's `target` must be a `hosting` Target.
   - `kind` is free text printed as written in the Target's header, so use a short form: `region`, `zone`, `network`, `subnet`, `plan`, `cluster`, `node-pool`.
   - `parent` nests it in the parent's file. A Target can't be moved; remove it and add it again.
   - Target ids share the Project's id namespace with Elements. Reuse a Target from another Project as `project:id`, resolved with `search_elements` or `get_deployments`.
3. **Deployment.** `upsert_deployment(project, service, environment, target, fields, file?)`:
   - `fields`: `url` (the Service's main URL in that Environment), `endpoints` (`[{name, url}]` for further named URLs: admin, health, gRPC), `instances` (see Scaling) and `networks` (the network Targets, such as subnets, it is attached to, each once; the Networking View `networking/<env>` draws the Deployment in each, and in the nearest network Target above its `target`, such as the subnet its node pool sits in; it leaves out a Deployment attached to neither).
   - A new Deployment goes beside the Project's other Deployments unless `file` is given.
4. **Finish** the edit loop.

## Infrastructure View

`infrastructure/<env>` draws each Environment's Locations, the Hosting Targets in them (with their size, OS and scaling) and the Deployments on each, with no edges. It draws a Hosting Target when it or a Target below it runs a Deployment of that Environment, or when no Deployment uses it at all; the Networking View picks its Network Targets the same way. A Hosting Target nested in a network is drawn in its nearest Location. A Saved View uses `level: infrastructure` with `environment`, and `targets` to narrow it.

## Scaling

`instances` says how many copies of the Service run on the Target: a whole number for a fixed count, `{min, max}` for an autoscale range. Leave it out for one. A scaled Deployment draws as a stack with a `×3` or `2–10` chip.

- **Use `instances`** for interchangeable copies on one Target: an App Service plan running N workers, a Kubernetes Deployment with N replicas, an autoscaling group.
- **Use separate Deployments** when where each copy runs is the point: one per availability zone, one per named VM, the members of a Solr or ZooKeeper ensemble. Give each its own Target, so the View shows the placement.
- Don't put the count in the Target's name ("autoscale 2–10"): one Target can host Deployments that scale differently.

## Example

```yaml
targets:
  eu-west-1:
    name: EU West 1
    kind: region
    category: location
    targets:
      eks-main:
        name: Main EKS
        kind: eks
        category: hosting
deployments:
  - service: cart
    environment: prod
    target: eks-main
    url: https://cart.example.com
    instances: 3 # fixed: three interchangeable copies
    endpoints:
      - name: health
        url: https://cart.example.com/healthz
  - service: search
    environment: prod
    target: eks-main
    instances: { min: 2, max: 10 } # autoscale range
```
