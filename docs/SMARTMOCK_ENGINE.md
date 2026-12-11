# SmartMock Engine

SmartMock is a deterministic, local workflow simulator. It is not an LLM and does not execute shell commands, edit files, browse the web, or invoke external services.

## Pipeline

1. **IntentParser** normalizes the request and classifies its broad domain, goals, and explicit constraints using deterministic rules.
2. **ContextManager** keeps a bounded in-memory history per session. Context is isolated by session ID, reused for recognized follow-up requests, bounded with least-recently-used eviction, and not durable across process restarts.
3. **KnowledgeRegistry** builds a read-only specialist index from `@aicomp/shared` agent definitions.
4. **AgentRouter** ranks specialists using domain hints and profile keyword overlap. An explicit valid specialist target takes precedence.
5. **TaskPlanner** turns the parsed request and routing decision into a small dependency-aware task plan with acceptance criteria.
6. **RuleEngine** validates task IDs, assignments, dependency references, and dependency cycles. High-impact requests receive a warning; SmartMock never executes them.
7. **ResultAggregator** combines simulated task outcomes and preserves the distinction between simulated and completed work.

## Guarantees and limitations

- No provider credentials are required in SmartMock mode.
- No external AI request or tool execution is performed.
- Task results use the `SIMULATED` status; `completedTasks` remains zero.
- The context manager is bounded and in-memory only. Persistent memory belongs to a separate project phase.
- Routing and classification are heuristic and may be wrong. They should not be presented as model reasoning.
- The event stream uses the existing AgentEvent contract and includes the originating session key.

## Verification

The orchestrator unit suite covers Indonesian intent parsing, bounded session isolation, specialist routing, plan validation (including missing/cyclic dependencies), aggregation semantics, event emission, and honest simulation labeling. Workspace CI remains the acceptance gate for typecheck, tests, and build.