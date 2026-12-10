import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { TopBar } from "./components/ui.jsx";
import Home from "./pages/Home.jsx";
import Exams from "./pages/Exams.jsx";
import Setup from "./pages/Setup.jsx";
import ExamDetail from "./pages/ExamDetail.jsx";
import Join from "./pages/Join.jsx";
import Sit from "./pages/Sit.jsx";
import Review from "./pages/Review.jsx";
import Settings from "./pages/Settings.jsx";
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
  else if (a === "review") page = b === "exam" ? <Review examId={c} /> : <Review sessionId={b} />;
  else if (a === "settings") page = <Settings />;
  else page = <Home />;
  return (
    <>
      <TopBar route={r} />
      {page}
    </>
  );
}

createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);
