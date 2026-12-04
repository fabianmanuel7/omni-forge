# Local wire acceptance tests

From this directory, install the fixture-only Node dependencies with `npm ci --ignore-scripts`. The adjacent `client/` must have its own dependencies installed using its lockfile.

- `node --test fixture.self.test.js`: test the loopback fixtures independently using a reference Minecraft protocol library.
- `npm test`: test the actual client CLI, real TCP 1.20.1 vanilla control and synthetic Forge v3 status/login fixtures. The mock Forge target tests refusal and negotiation, not a successful real Forge player session.
- `node bench-loopback.js PORT 65 forge`: run one measured client against an existing authorized isolated copy listening on 127.0.0.1. The measurement reports Linux process max RSS, not the cgroup peak of a deployed service. Confirm server-side player presence, reconnect, keepalive, and any pack-specific state independently, then measure an isolated systemd cgroup before a fit claim.

The clients and fixture drivers target loopback only. Dependencies and previously installed official Forge artifacts are fetched separately by their respective tooling. Offline-form login is permitted only in test fixtures deliberately listening on loopback. For the status tests, note Forge 47.4.10 stores "server accepts an absent channel" in the misleading wire field named `required`; false means absence is rejected. Both its packed and expanded formats follow this source behavior.

For an isolated real stock Forge control, run `./real-plain.sh /absolute/path/libraries /absolute/path/java17 /absolute/path/approved-test-eula.txt`. It creates a fresh world on loopback, runs two independent measured joins with mandatory keepalives, checks the server player list and join/leave log, then stops the temporary Java server. It does not reproduce a live pack or the EC2 memory environment.
