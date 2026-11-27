import Footer from "./Footer";
import Navbar from "./Navbar";

export default function SiteLayout({ children, showFooter = true }) {
  return (
    <div className="flex min-h-screen flex-col text-slate-900">
      <Navbar />
      <main className="relative flex-1 bg-slate-50">
        <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-64 bg-slate-100/70" />
        {children}
      </main>
      {showFooter && <Footer />}
    </div>
  );
}
