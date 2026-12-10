import type { Files } from "./workspace.ts";

/**
 * A Networking fixture: a peered pair of regional networks (and a hub attachment to the global one) with subnets, a
 * network that spans regions (top level), a sized node pool in a subnet with nothing on it, and
 * Deployments on a plan attached to two subnets, one subnet, and none.
 */
export const networkingWorkspace: Files = {
  "workspace.yaml": "teams:\n  core:\n    name: Core\nenvironments:\n  prod:\n    name: Production\n  staging:\n    name: Staging\n",
  "platform/project.yaml": "id: platform\nname: Platform\nowner: core\n",
  "platform/targets.yaml": `targets:
  eu:
    name: EU
    category: location
    kind: region
    targets:
      vnet-eu:
        name: VNet EU
        category: network
        kind: network
        address: 10.0.0.0/16
        connections:
          - { to: vnet-us, kind: peering, description: Cross-region }
        targets:
          snet-app:
            name: App subnet
            category: network
            kind: subnet
            address: 10.0.1.0/24
          snet-data:
            name: Data subnet
            category: network
            kind: subnet
            address: 10.0.2.0/24
            targets:
              pool:
                name: Pool
                category: hosting
                kind: node-pool
                size: Standard_D4s_v5
                os: linux
                scaling: { min: 2, max: 6 }
      plan-eu:
        name: Plan EU
        category: hosting
        kind: plan
  us:
    name: US
    category: location
    kind: region
    targets:
      vnet-us:
        name: VNet US
        category: network
        kind: network
        address: 10.1.0.0/16
        connections:
          - { to: global, kind: hub }
  global:
    name: Global VPC
    category: network
    kind: vpc
    targets:
      snet-edge:
        name: Edge subnet
        category: network
        kind: subnet
`,
  "shop/project.yaml": "id: shop\nname: Shop\nowner: core\n",
  "shop/model.yaml": `services:
  web:
    name: Web
    relationships:
      - to: api
  api:
    name: Api
  worker:
    name: Worker
deployments:
  - { service: web, environment: prod, target: platform:plan-eu, networks: [platform:snet-app, platform:snet-data] }
  - { service: api, environment: prod, target: platform:plan-eu, networks: [platform:snet-app] }
  - { service: worker, environment: prod, target: platform:plan-eu }
  - { service: web, environment: staging, target: platform:plan-eu, networks: [platform:snet-app] }
`,
};
