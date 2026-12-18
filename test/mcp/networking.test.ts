import { describe, expect, it } from "vitest";
import { networkingWorkspace } from "../support/networking.ts";
import { connect } from "../support/mcp.ts";

describe("Networking over MCP", () => {
  it("upserts a Deployment with networks, returns it from get_deployments, and renders networking/<env>", async () => {
    const { call, text } = await connect(networkingWorkspace);
    const written = await call("upsert_deployment", { project: "shop", service: "worker", environment: "prod", target: "platform:plan-eu", fields: { networks: ["platform:snet-data"] } });
    expect(written.isError).toBeFalsy();

    const got = await call("get_deployments", { service: "shop:worker" });
    expect(got.structuredContent).toMatchObject({ deployments: [{ target: "platform:plan-eu", targetPath: [{ id: "platform:eu" }, { id: "platform:plan-eu" }], networks: ["platform:snet-data"] }] });
    expect(text(got)).toContain("in platform:snet-data");

    const view = await call("get_view", { id: "networking/prod" });
    expect(view.structuredContent).toMatchObject({ kind: "networking", title: "Production (Networking)" });
    const nodes = (view.structuredContent as { nodes: { id: string; address?: string }[] }).nodes;
    expect(nodes.map((n) => n.id)).toContain("shop:worker@platform:plan-eu@platform:snet-data");
    expect(nodes.find((n) => n.id === "platform:snet-data")?.address).toBe("10.0.2.0/24");
  });

  it("upserts connections on a Network Target and renders them as edges", async () => {
    const { call } = await connect(networkingWorkspace);
    const written = await call("upsert_target", { project: "platform", id: "vnet-eu", fields: { connections: [{ to: "vnet-us", kind: "vpn" }] } });
    expect(written.isError).toBeFalsy();
    const view = await call("get_view", { id: "networking/prod" });
    expect((view.structuredContent as { edges: { from: string; to: string; connection?: { kind: string } }[] }).edges.find((e) => e.from === "platform:vnet-eu")).toMatchObject({ to: "platform:vnet-us", connection: { kind: "vpn" } });

    const bad = await call("upsert_target", { project: "platform", id: "vnet-eu", fields: { connections: [{ to: "plan-eu", kind: "vpn" }] } });
    expect(bad.isError).toBe(true);
    expect(JSON.stringify(bad.structuredContent)).toContain("invalid-connection");
  });

  it("writes a summary on a Target and a connection, and returns the Target's in its chain", async () => {
    const { call } = await connect(networkingWorkspace);
    const written = await call("upsert_target", { project: "platform", id: "vnet-eu", fields: { summary: "The EU network", connections: [{ to: "vnet-us", kind: "vpn", summary: "Backup tunnel", description: "Long write-up." }] } });
    expect(written.isError).toBeFalsy();
    const view = await call("get_view", { id: "networking/prod" });
    expect((view.structuredContent as { edges: { connection?: unknown }[] }).edges.map((e) => e.connection)).toContainEqual({ kind: "vpn", description: "Backup tunnel" });

    await call("upsert_deployment", { project: "shop", service: "worker", environment: "prod", target: "platform:plan-eu", fields: { networks: ["platform:snet-data"] } });
    const got = await call("get_deployments", { service: "shop:worker" });
    expect(got.structuredContent).toMatchObject({ deployments: [{ targetPath: [{ id: "platform:eu", summary: null }, { id: "platform:plan-eu", summary: null, description: null }] }] });

    const bad = await call("upsert_target", { project: "platform", id: "vnet-eu", fields: { summary: "A\nB" } });
    expect(bad.isError).toBe(true);
  });

  it("refuses an address on a location Target and a network that is not a Network Target", async () => {
    const { call } = await connect(networkingWorkspace);
    const address = await call("upsert_target", { project: "platform", id: "eu", fields: { address: "10.0.0.0/8" } });
    expect(address.isError).toBe(true);
    expect(JSON.stringify(address.structuredContent)).toContain("address-on-non-network");

    const network = await call("upsert_deployment", { project: "shop", service: "worker", environment: "prod", target: "platform:plan-eu", fields: { networks: ["platform:plan-eu"] } });
    expect(network.isError).toBe(true);
    expect(JSON.stringify(network.structuredContent)).toContain("invalid-network");
  });
});
