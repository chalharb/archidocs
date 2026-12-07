import { loadWorkspace, type Files } from "./workspace.ts";

/** A shop whose web calls api, which calls cache and db, and Dynamic View `flow` written from `steps` YAML. */
export const base: Files = {
  "workspace.yaml": "teams:\n  core:\n    name: Core\n",
  "shop/project.yaml": "id: shop\nname: Shop\nowner: core\n",
  "shop/model.yaml": `services:
  web:
    name: Web
    relationships:
      - to: api
  api:
    name: API
    relationships:
      - to: cache
      - to: db
  cache:
    name: Cache
  db:
    name: DB
`,
};

export const load = (steps: string) => loadWorkspace({ ...base, "shop/views.yaml": `views:\n  dynamic:\n    flow:\n      title: Flow\n      steps:\n${steps.replace(/^/gm, "        ")}\n` });

export const nested = `- { from: web, to: api }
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
      - par:
          - steps:
              - { from: api, to: cache }
          - steps:
              - { from: api, to: db }
      - { from: web, to: api }
- { from: web, to: api, description: last }`;
