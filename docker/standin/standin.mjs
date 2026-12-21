// A stand-in for one dependency link: a server that answers after a delay, and
// a client that calls it the way the experiment says. It reads only these
// variables, never a file or a command, and prints one JSON line.
import { createServer } from "node:http";

const number = (name, fallback, min, max) => {
  const value = Number(process.env[name] ?? fallback);
  return Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
};

if (process.env.ROLE === "serve") {
  const delay = number("DELAY_MS", 0, 0, 5000);
  createServer((_request, response) => {
    setTimeout(() => response.end("ok"), delay);
  }).listen(8080, "0.0.0.0");
} else if (process.env.ROLE === "call") {
  const target = "http://dependency:8080/";
  const requests = number("REQUESTS", 20, 1, 50);
  const timeout = number("TIMEOUT_MS", 1000, 50, 5000);
  const retries = number("RETRIES", 0, 0, 3);
  const fallback = process.env.FALLBACK === "true";
  const waitForIt = process.env.WAIT_READY === "true";

  const once = async () => {
    const started = performance.now();
    try {
      // Plain HTTP on purpose: a private network with no outbound traffic.
      // nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request
      const response = await fetch(target, {
        signal: AbortSignal.timeout(timeout),
      });
      await response.text();
      return { ok: response.ok, ms: performance.now() - started };
    } catch {
      return { ok: false, ms: performance.now() - started };
    }
  };

  if (waitForIt) {
    for (let i = 0; i < 40 && !(await once()).ok; i++) {
      await new Promise((done) => setTimeout(done, 250));
    }
  }
  const times = [];
  let ok = 0;
  let served = 0;
  let failed = 0;
  for (let i = 0; i < requests; i++) {
    const started = performance.now();
    let good = false;
    for (let attempt = 0; attempt <= retries && !good; attempt++) {
      good = (await once()).ok;
    }
    times.push(performance.now() - started);
    if (good) ok++;
    else if (fallback) served++;
    else failed++;
  }
  times.sort((a, b) => a - b);
  const at = (share) =>
    Math.round(
      times[Math.min(times.length - 1, Math.floor(share * times.length))],
    );
  console.log(
    JSON.stringify({
      requests,
      ok,
      fallback: served,
      failed,
      p50Ms: at(0.5),
      p95Ms: at(0.95),
      maxMs: Math.round(times.at(-1)),
    }),
  );
} else {
  console.error("ROLE must be serve or call");
  process.exit(2);
}
