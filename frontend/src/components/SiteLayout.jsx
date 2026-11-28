
import Footer from "./Footer";
import Navbar from "./Navbar";

export default function SiteLayout({
  children,
  showFooter = true,
}) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-slate-50 text-slate-900">

      {/* Navigation */}
      <div className="relative z-50 shrink-0">
        <Navbar />
      </div>

      {/* Main Content */}
      <main className="relative isolate flex-1 pt-[88px] sm:pt-[92px]">
        {/* Subtle background accents */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
        >
          <div className="absolute inset-x-0 top-0 h-80 bg-gradient-to-b from-blue-50/70 via-slate-50/50 to-transparent" />

          <div className="absolute -right-40 top-20 h-96 w-96 rounded-full bg-blue-100/20 blur-3xl" />

          <div className="absolute -left-40 top-[480px] h-96 w-96 rounded-full bg-indigo-100/20 blur-3xl" />
        </div>

        {/* Page Content */}
        <div className="relative z-0 min-h-full">
          {children}
        </div>
      </main>

      {/* Footer */}
      {showFooter && (
        <div className="relative z-10 mt-auto">
          <Footer />
        </div>
      )}
    </div>
  );
}
