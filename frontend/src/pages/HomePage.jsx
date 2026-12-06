import { useEffect } from "react";
import { DIAGRAM_TYPES } from "../schema/canonical";
import { useUiStore } from "../state/uiStore";
import { useAuthStore } from "../state/authStore";
import { navigate, scrollToSection, useRoute } from "../routing/router";
import { ArrowRight, Moon, Sparkles, Sun } from "lucide-react";
import { CategoryArt, FeatureIcon, HeroPreview } from "./HomeArt";
import "./landing.css";
import "./landing-refresh.css";

/**
 * The marketing homepage. It is presentation only: the editor, the recognition
 * pipeline and the stores behind them are reused untouched, and every call to
 * action routes into the existing editor (`#/editor`).
 */

// Ids must match DIAGRAM_TYPES in schema/canonical.js — the editor's own list of
// supported diagram families. Nothing else may be offered here.
const CATEGORIES = [
  {
    type: "er",
    title: "ER Diagrams",
    description:
      "Entities, attributes, weak entities and relationships with cardinalities — recognised from your sketch and kept editable.",
  },
  {
    type: "dfd",
    title: "Data Flow Diagrams",
    description:
      "Processes, external entities, data stores and labelled flows, laid out as a flowing diagram you can rearrange.",
  },
  {
    type: "uml",
    title: "UML Diagrams",
    description:
      "Classes with attributes and methods, interfaces, packages and stick-figure actors for use-case views.",
  },
  {
    type: "flowchart",
    title: "Flowcharts",
    description:
      "Terminators, processes and decisions detected by a custom YOLO model, with every arrow turned into a real connector.",
  },
];

const FEATURES = [
  {
    icon: "recognition",
    title: "AI-powered diagram recognition",
    body: "Vision models read the shapes, text and arrows in a photograph of your sketch and rebuild them as a structured diagram — no tracing by hand.",
  },
  {
    icon: "digitize",
    title: "Hand-drawn diagram digitization",
    body: "Upload a phone photo or a scan. SmartSketch straightens wobbly lines into correct notation shapes and keeps the handwriting as editable labels.",
  },
  {
    icon: "canvas",
    title: "Interactive React Flow canvas",
    body: "Drag, resize, reconnect, group, lock and undo on a real React Flow canvas with snapping, pages and a properties panel.",
  },
  {
    icon: "chat",
    title: "Rule-based chatbot editing",
    body: "Type “add a decision after step 3” or “rename the Login node” and the parser turns the sentence into canvas commands.",
  },
  {
    icon: "yolo",
    title: "YOLO-based flowchart detection",
    body: "A custom-trained object detector finds flowchart symbols at bounding-box precision before the text pass runs.",
  },
  {
    icon: "export",
    title: "Export to PNG, SVG and JSON",
    body: "Publish a PNG or a vector SVG, or save the whole multi-page document as JSON that reopens for further editing.",
  },
];

const STEPS = [
  {
    icon: "digitize",
    title: "Upload a hand-drawn diagram",
    body: "Drop in a photograph or scan of your sketch — a flowchart on paper, a whiteboard, or a notebook page.",
  },
  {
    icon: "recognition",
    title: "AI recognizes diagram elements",
    body: "YOLO locates the shapes, the vision model transcribes labels and arrows, and the fusion step assembles the diagram.",
  },
  {
    icon: "canvas",
    title: "Edit the generated diagram",
    body: "Fix a label, add a shape, reroute an arrow or ask the chatbot — everything on the canvas is editable.",
  },
  {
    icon: "export",
    title: "Export and save",
    body: "Download PNG or SVG for sharing, or save a JSON document you can reopen and keep editing later.",
  },
];

const TEMPLATES = [
  { type: "flowchart", title: "Approval flow", body: "Start, decision, approve and reject branches." },
  { type: "dfd", title: "Order pipeline", body: "Customer, process, data store and outputs." },
  { type: "er", title: "Library schema", body: "Books, members and loans with cardinalities." },
  { type: "uml", title: "Domain model", body: "Classes, attributes and an actor for use cases." },
];

/** Open the editor on a fresh document of `type`, then navigate there. */
function startDiagram(type) {
  navigate(`/editor?type=${encodeURIComponent(type)}&new=1`);
}

function NavLink({ href, children, onClick }) {
  return (
    <a className="lp-nav-link" href={href} onClick={onClick}>
      {children}
    </a>
  );
}

export default function HomePage() {
  const route = useRoute();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

  // "#features" from a link elsewhere in the app: scroll once home is painted.
  useEffect(() => {
    if (!route.section) return;
    const timer = window.setTimeout(() => scrollToSection(route.section), 60);
    return () => window.clearTimeout(timer);
  }, [route.section]);

  const jumpTo = (id) => (event) => {
    event.preventDefault();
    scrollToSection(id);
    navigate("/", { replace: true });
  };

  return (
    <div className="lp-shell">
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <a className="lp-brand" href="#/" aria-label="SmartSketch home">
            <span className="brand-mark" aria-hidden="true" />
            <span className="lp-brand-text">
              Smart<span>Sketch</span>
            </span>
          </a>

          <nav className="lp-nav-links" aria-label="Main">
            <NavLink href="#/" onClick={jumpTo("top")}>
              Home
            </NavLink>
            <NavLink href="#features" onClick={jumpTo("features")}>
              Features
            </NavLink>
            <NavLink href="#templates" onClick={jumpTo("templates")}>
              Templates
            </NavLink>
            <NavLink href="#about" onClick={jumpTo("about")}>
              About
            </NavLink>
          </nav>

          <div className="lp-nav-actions">
            <button
              type="button"
              className="lp-icon-btn"
              onClick={toggleTheme}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >
              {theme === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
            </button>

            {user ? (
              <>
                <a className="lp-avatar" href="#/dashboard" title={`${user.name} — open My Projects`}>
                  <span aria-hidden="true">{user.initials}</span>
                  <span className="lp-avatar-name">My Projects</span>
                </a>
                <button type="button" className="lp-btn lp-btn-ghost" onClick={signOut}>
                  Log out
                </button>
              </>
            ) : (
              <>
                <a className="lp-btn lp-btn-ghost" href="#/login">
                  Login
                </a>
                <a className="lp-btn lp-btn-primary" href="#/register">
                  Sign Up
                </a>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        <section className="lp-hero" id="top">
          <div className="lp-hero-copy">
            <span className="lp-eyebrow">AI diagram recognition</span>
            <h1>
              <span>Turn your hand-drawn</span>
              <span>diagrams into</span>
              <span className="lp-hero-accent">editable designs</span>
            </h1>
            <p className="lp-lede">
              SmartSketch uses AI-powered diagram recognition to transform hand-drawn diagrams into
              structured, editable digital diagrams.
            </p>
            <div className="lp-hero-actions">
              <button type="button" className="lp-btn lp-btn-primary lp-btn-lg" onClick={() => startDiagram("flowchart")}>
                Create New Diagram
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <a className="lp-btn lp-btn-outline lp-btn-lg" href="#features" onClick={jumpTo("features")}>
                Explore Features
              </a>
            </div>
            <ul className="lp-hero-points">
              <li>Custom YOLO shape detection</li>
              <li>Text and arrows read by vision models</li>
              <li>No account needed to start</li>
            </ul>
          </div>
          <div className="lp-hero-visual">
            <div className="lp-hero-glow" aria-hidden="true" />
            <div className="lp-preview-card">
              <HeroPreview />
              <span className="lp-preview-divider" aria-hidden="true" />
              <span className="lp-preview-badge">
                <Sparkles size={13} aria-hidden="true" />
                AI transform
              </span>
            </div>
          </div>
        </section>

        <section className="lp-section" aria-labelledby="categories-title">
          <div className="lp-section-head">
            <h2 id="categories-title">Start with a diagram type</h2>
            <p>
              Pick the notation you are sketching. Each one opens the editor with the matching shape
              library, recognition mode and diagram type already selected.
            </p>
          </div>

          <div className="lp-category-grid">
            {CATEGORIES.map((category, index) => (
              <button
                key={category.type}
                type="button"
                className="lp-category-card"
                style={{ animationDelay: `${index * 60}ms` }}
                onClick={() => startDiagram(category.type)}
                aria-label={`Start a new ${category.title} diagram`}
              >
                <div className="lp-category-art">
                  <CategoryArt type={category.type} />
                </div>
                <h3>{category.title}</h3>
                <p>{category.description}</p>
                <span className="lp-card-cta">
                  Create diagram
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                    <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="lp-section" id="features" aria-labelledby="features-title">
          <div className="lp-section-head">
            <h2 id="features-title">Built for sketches, made for real editing</h2>
            <p>
              Recognition gets you into the editor fast. The canvas, the chatbot, imports and exports
              are what make the result usable afterwards.
            </p>
          </div>

          <div className="lp-feature-grid">
            {FEATURES.map((feature, index) => (
              <article key={feature.title} className="lp-feature-card" style={{ animationDelay: `${index * 50}ms` }}>
                <span className="lp-feature-badge">
                  <FeatureIcon name={feature.icon} />
                </span>
                <h3>{feature.title}</h3>
                <p>{feature.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-section lp-how" aria-labelledby="how-title">
          <div className="lp-section-head">
            <h2 id="how-title">How it works</h2>
            <p>Four steps from a photograph of paper to a diagram you can keep editing.</p>
          </div>

          <ol className="lp-steps">
            {STEPS.map((step, index) => (
              <li key={step.title} className="lp-step">
                <span className="lp-step-number">{index + 1}</span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="lp-section" id="templates" aria-labelledby="templates-title">
          <div className="lp-section-head">
            <h2 id="templates-title">Quick-start templates</h2>
            <p>
              Open the editor with the right notation, then sketch it out with the shape library — or
              upload the drawing you already made.
            </p>
          </div>

          <div className="lp-template-grid">
            {TEMPLATES.map((template) => (
              <button
                key={`${template.type}-${template.title}`}
                type="button"
                className="lp-template-card"
                onClick={() => startDiagram(template.type)}
              >
                <span className="lp-template-type">{DIAGRAM_TYPES.find((t) => t.id === template.type)?.label}</span>
                <h3>{template.title}</h3>
                <p>{template.body}</p>
              </button>
            ))}
          </div>
        </section>

        <section className="lp-section lp-about" id="about" aria-labelledby="about-title">
          <div className="lp-about-grid">
            <div>
              <h2 id="about-title">About SmartSketch</h2>
              <p>
                SmartSketch is a diagramming tool for the moment before the diagram exists: the page
                in <mark className="lp-mark">your notebook</mark>. It pairs a custom-trained YOLO detector for flowchart symbols with
                vision-model transcription of the handwriting and arrows around them, then hands the
                result to a full React Flow editor.
              </p>
              <p>
                The recognition is only the entry point. A rule-based chatbot edits the diagram in
                plain language, draw.io XML and PlantUML can be imported, and the finished work
                exports to PNG, SVG or a JSON document that reopens exactly where you left off.
              </p>
            </div>
            <ul className="lp-about-stats">
              <li>
                <strong>4</strong>
                <span>diagram families with dedicated notation</span>
              </li>
              <li>
                <strong>3</strong>
                <span>export formats: PNG, SVG and JSON</span>
              </li>
              <li>
                <strong>Local</strong>
                <span>your sketch is processed by your own backend</span>
              </li>
            </ul>
          </div>
        </section>

        <section className="lp-cta">
          <div className="lp-cta-inner">
            <div>
              <h2>Have a sketch on your desk?</h2>
              <p>Open the editor and turn it into a diagram you can edit, keep and export.</p>
            </div>
            <button type="button" className="lp-btn lp-btn-primary lp-btn-lg" onClick={() => startDiagram("flowchart")}>
              Create New Diagram
            </button>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <div className="lp-footer-brand">
            <a className="lp-brand" href="#/">
              <span className="brand-mark" aria-hidden="true" />
              <span className="lp-brand-text">
                Smart<span>Sketch</span>
              </span>
            </a>
            <p>
              AI-powered hand-drawn diagram digitization and interactive editing. Sketch on paper,
              keep editing on screen.
            </p>
          </div>

          <div className="lp-footer-col">
            <h3>Product</h3>
            <a href="#features" onClick={jumpTo("features")}>
              Features
            </a>
            <a href="#templates" onClick={jumpTo("templates")}>
              Templates
            </a>
            <a href="#/editor">Open editor</a>
          </div>

          <div className="lp-footer-col">
            <h3>Project</h3>
            <a href="#about" onClick={jumpTo("about")}>
              About
            </a>
            <a href="#/login">Login</a>
            <a href="#/register">Sign Up</a>
          </div>

          <div className="lp-footer-col">
            <h3>Contact</h3>
            <a href="mailto:hello@smartsketch.app">hello@smartsketch.app</a>
            <a href="#about" onClick={jumpTo("about")}>
              Project information
            </a>
          </div>
        </div>

        <div className="lp-footer-bottom">
          <span>© {new Date().getFullYear()} SmartSketch. All rights reserved.</span>
          <span>Diagrams stay yours — recognition runs on your own backend.</span>
        </div>
      </footer>
    </div>
  );
}
