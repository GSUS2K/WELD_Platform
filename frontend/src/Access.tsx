import { useState } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  ShieldCheck,
  UserRound,
  LockKeyhole,
} from "lucide-react";
import { api, B, type Obj } from "./ui";

export function FullName() {
  return (
    <span className="fullName">
      <strong>W</strong>eld <strong>E</strong>valuation, <strong>L</strong>
      ogging &amp; <strong>D</strong>ocumentation
    </span>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <svg viewBox="0 0 40 36" aria-hidden="true">
        <path d="M1 4h8l8 20-4 9zM13 4h8l4 10-4 10z" fill="currentColor" />
        <path d="M30 4h9L27 33h-9z" fill="#30d6c1" />
      </svg>
      WELD
    </div>
  );
}

// Orthographic spool drawing. Each flange is built from concentric faces and a bolt circle.
function Spool() {
  const bolts = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6);
  function face(x: number, r: number, holes = false, inner = false) {
    return (
      <g transform={`translate(${x} 0) scale(.51 1)`}>
        <circle r={r} fill="#113e53" />
        {holes && (
          <>
            <circle r={r - 6} />
            <circle r={r - 19} strokeDasharray="5 5" opacity=".6" />
            {bolts.map((a) => (
              <circle
                key={a}
                r="7"
                cx={Math.cos(a) * (r - 19)}
                cy={Math.sin(a) * (r - 19)}
                fill="#052235"
              />
            ))}
          </>
        )}
        {inner && (
          <>
            <circle r={r - 37} fill="#175063" />
            <circle r={r - 43} />
            <circle r="49" fill="#072638" />
            <path d="M-33 -36Q10 0 -33 36" opacity=".55" />
          </>
        )}
      </g>
    );
  }
  function tube(a: number, b: number, r: number, holes = false, inner = false) {
    return (
      <g>
        {face(a, r)}
        <path
          fill="url(#steel)"
          d={`M${a} ${-r}H${b}V${r}H${a}A${r * 0.51} ${r} 0 0 1 ${a} ${-r}`}
        />
        {[-0.9, -0.77, -0.64, 0.74, 0.88].map((y) => (
          <path
            key={y}
            opacity=".23"
            d={`M${a - r * 0.51 * Math.sqrt(1 - y * y)} ${r * y}H${b}`}
          />
        ))}
        {face(b, r, holes, inner)}
      </g>
    );
  }
  return (
    <svg className="spool" viewBox="0 0 760 570" aria-hidden="true">
      <defs>
        <linearGradient id="steel" x2="0" y2="1">
          <stop stopColor="#24697a" />
          <stop offset=".28" stopColor="#185568" />
          <stop offset=".7" stopColor="#0b3044" />
          <stop offset="1" stopColor="#114157" />
        </linearGradient>
      </defs>
      <g
        fill="none"
        stroke="#67c1ce"
        strokeWidth="1.15"
        transform="translate(92 138) rotate(28)"
      >
        <path
          opacity=".6"
          strokeDasharray="12 5 2 5"
          d="M-90 0H716M0 -135V152M615 -135V152"
        />
        {tube(0, 22, 102, true)}
        {tube(22, 75, 66)}
        {tube(75, 260, 56)}
        <g stroke="#ffc070">{tube(259, 267, 59)}</g>
        {tube(267, 337, 56)}
        {tube(337, 374, 65)}
        {tube(374, 398, 102, true, true)}
        <g opacity=".48" strokeDasharray="5 5">
          {bolts.map((a) => (
            <path
              key={a}
              d={`M${398 + 42 * Math.cos(a)} ${83 * Math.sin(a)}h123`}
            />
          ))}
        </g>
        <g stroke="#44e5cb">{tube(458, 464, 71, false, true)}</g>
        {tube(513, 536, 102, true)}
        {tube(536, 575, 66)}
        {tube(575, 620, 56)}
        <ellipse cx="620" rx="25" ry="49" fill="#092736" />
        <ellipse cx="622" rx="24" ry="47" />
        <path
          d="M0 117v65m398 -65v65M0 165H398m-398 -6v12m398 -12v12M0 165l10 -3v6zM398 165l-10 -3v6z"
          opacity=".8"
        />
        <text x="155" y="157" fill="#9ad4df" stroke="none">
          SPOOL 01
        </text>
      </g>
      <g fill="none" stroke="#95dddf">
        <path d="M208 142L264 62H376M507 326L586 196H698" />
        <circle cx="208" cy="142" r="4" />
        <circle cx="507" cy="326" r="4" />
      </g>
      <g fill="#aee3ed">
        <text x="270" y="51">
          01 / PIPE
        </text>
        <text x="592" y="185">
          03 / GASKET
        </text>
      </g>
      <g stroke="#ffc070" fill="none">
        <path d="M282 282L210 383H82" />
        <circle cx="282" cy="282" r="5" />
      </g>
      <text x="82" y="372" fill="#ffcb91">
        02 / WELD
      </text>
    </svg>
  );
}
export default function Access({ me, busy, run, msg }: Obj) {
  const [show, toggle] = useState(false);
  return (
    <main className="access">
      <section className="blueprint">
        <Brand />
        <Spool />
        <div className="drawingCaption">
          <span>FIG. 01　/　PIPING ASSEMBLY</span>
          <span>ISOMETRIC VIEW</span>
        </div>
      </section>
      <section className="accessForm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            run(() =>
              api(
                "login?first=" +
                  !!me.setup +
                  "&demo=" +
                  f.has("demo") +
                  (me.setup ? "&processing=true" : ""),
                {
                  name: f.get("name"),
                  password: f.get("password"),
                },
              ),
            );
          }}
        >
          <Brand />
          <div className="eyebrow">
            <FullName />
          </div>
          <h1>{me.setup ? "Create administrator" : "Sign in to WELD"}</h1>
          <p>
            {me.setup
              ? "Set up the first account for this computer."
              : "Use your local account to access your projects."}
          </p>
          <label>
            Username
            <div className="credential">
              <UserRound />
              <input
                name="name"
                autoComplete="username"
                placeholder="Enter username"
                required
              />
            </div>
          </label>
          <label>
            Password
            <div className="credential">
              <LockKeyhole />
              <input
                name="password"
                type={show ? "text" : "password"}
                autoComplete={me.setup ? "new-password" : "current-password"}
                minLength={12}
                placeholder={
                  me.setup ? "At least 12 characters" : "Enter password"
                }
                required
              />
              <button
                type="button"
                aria-label={show ? "Hide password" : "Show password"}
                onClick={() => toggle(!show)}
              >
                {show ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </label>
          {me.setup && (
            <label>
              <input type="checkbox" name="demo" /> Include synthetic training
              data
            </label>
          )}
          {msg}
          <B disabled={busy}>
            {busy ? "Connecting…" : me.setup ? "Create workspace" : "Sign in"}
            <ArrowRight />
          </B>
          <div className="row privacy">
            <ShieldCheck />
            Local workspace · 127.0.0.1
          </div>
        </form>
      </section>
    </main>
  );
}
