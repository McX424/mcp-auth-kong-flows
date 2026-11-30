# MCP auth through Kong: two typical flows

Presentation visuals (1920×1080) for MCP server authentication behind a Kong MCP gateway with Microsoft Entra ID.

- **Flow 1, pass-through:** for vendor SaaS MCP servers (Confluence, Splunk, Rally). The vendor issues its own OAuth token, and Kong forwards it while adding egress control, a tool allowlist, rate limits and logging.
- **Flow 2, broker:** for Databricks. An AWS workload uses workload identity federation (WIF) to get an Entra token, Kong validates it, and the token is exchanged (RFC 8693) for a Databricks token.

Each arrow names its call type: amber dashed is a browser redirect (front channel), blue is a back-channel token call, green is an MCP call, grey dotted is a local step.

## Overview
![Overview](overview-side-by-side-dark.png)

## Flow 1: Kong pass-through
![Flow 1](flow1-dark.png)

## Flow 2: Databricks broker with AWS WIF
![Flow 2](flow2-dark.png)

Light versions: [overview](overview-side-by-side-light.png), [flow 1](flow1-light.png), [flow 2](flow2-light.png).

Source: `src/` (re-render with `bash src/render.sh`).
