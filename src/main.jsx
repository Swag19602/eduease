import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { TopBar, Toaster } from "./components/ui.jsx";
import Palette from "./components/Palette.jsx";
import Report from "./pages/Report.jsx";
import Home from "./pages/Home.jsx";
import Exams from "./pages/Exams.jsx";
import Setup from "./pages/Setup.jsx";
import ExamDetail from "./pages/ExamDetail.jsx";
import Join from "./pages/Join.jsx";
import Sit from "./pages/Sit.jsx";
import Review from "./pages/Review.jsx";
import Settings from "./pages/Settings.jsx";
import Learners from "./pages/Learners.jsx";
import Research from "./pages/Research.jsx";
import Impact from "./pages/Impact.jsx";
import Verify, { Issue } from "./pages/Verify.jsx";
import Lab from "./pages/Lab.jsx";
import Talent from "./pages/Talent.jsx";
import Workspace, { Pricing } from "./pages/Workspace.jsx";
import Present from "./pages/Present.jsx";
import { useRoute } from "./lib/util.js";

function App() {
  const r = useRoute();
  const [a, b, c] = r;
  let page;
  if (!a) page = <Home />;
  else if (a === "exams") page = <Exams />;
  else if (a === "new") page = <Setup key="new" />;
  else if (a === "exam") page = <ExamDetail id={b} published={c === "published"} />;
  else if (a === "join") page = <Join key={b || "none"} code={b} />;
  else if (a === "sit") page = <Sit id={b} />;
  else if (a === "review") page = b === "exam" ? <Review examId={c} /> : b === "insights" ? <Review view="insights" /> : <Review sessionId={b} />;
  else if (a === "report") page = <Report id={b} />;
  else if (a === "settings") page = <Settings />;
  else if (a === "learners" || a === "learner") page = <Learners id={a === "learner" ? b : null} />;
  else if (a === "research") page = <Research />;
  else if (a === "impact") page = <Impact />;
  else if (a === "verify") page = <Verify key={b} param={b} />;
  else if (a === "credential") page = <Issue id={b} />;
  else if (a === "lab") page = <Lab key={b || "lab"} />;
  else if (a === "talent") page = <Talent />;
  else if (a === "workspace") page = <Workspace />;
  else if (a === "pricing") page = <Pricing />;
  else if (a === "present") page = <Present n={b} />;
  else page = <Home />;
  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
      <TopBar route={r} />
      <div id="main" tabIndex={-1} key={a || "home"} className="page">{page}</div>
      <Palette />
      <Toaster />
    </>
  );
}

createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);
