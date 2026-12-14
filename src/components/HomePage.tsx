import { Award, Lightbulb, Lock, Menu, ShieldCheck, TrendingUp, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';

interface HomePageProps {
  isAuthenticated: boolean;
  onOpenAdminPanel: () => void;
}

const EASE_SETTLE: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function HomePage({ isAuthenticated, onOpenAdminPanel }: HomePageProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const heritageMilestones = [
    {
      step: '01',
      era: 'Mukesh Kirana',
      title: 'Where Trust Began',
      summary:
        'A household name rooted in personal warmth, fair value, and unwavering everyday honesty with every family we served.',
    },
    {
      step: '02',
      era: 'MK Mart',
      title: 'Expanding Retail Horizons',
      summary:
        'A stronger store format bringing wider choice, structured aisles, and dependable quality while honoring our original values.',
    },
    {
      step: '03',
      era: 'MM Mart',
      title: 'The Future Takes Shape',
      summary:
        'Our ambitious next chapter—combining heritage trust with modern retail standards for a recognized, enduring brand identity.',
    },
  ];

  const coreValues = [
    {
      title: 'TRUST',
      description: 'Building lasting relationships through honesty and commitment.',
      icon: ShieldCheck,
    },
    {
      title: 'QUALITY',
      description: 'Striving to provide customers with dependable products and experiences.',
      icon: Award,
    },
    {
      title: 'INNOVATION',
      description: 'Embracing new ideas and technology to improve shopping experiences.',
      icon: Lightbulb,
    },
    {
      title: 'GROWTH',
      description: 'Moving forward with ambition, responsibility and dedication.',
      icon: TrendingUp,
    },
  ];

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      {/* 1. Topmost Spiritual Welcome Block */}
      <div className="bg-[#033D30] border-b border-[#D4AF37]/45 px-4 py-3.5 sm:py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-center gap-4">
          <span
            aria-hidden="true"
            className="hidden sm:inline-flex items-center gap-2 text-[#D4AF37]/75"
          >
            <span className="h-px w-10 bg-gradient-to-r from-transparent to-[#D4AF37]" />
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
              <path d="M5 0L10 5L5 10L0 5L5 0Z" fill="#D4AF37" />
            </svg>
          </span>

          <p className="font-devanagari text-center text-lg sm:text-xl font-semibold tracking-wide text-[#E6C767]">
            श्री पार्श्वनाथाय नमः
          </p>

          <span
            aria-hidden="true"
            className="hidden sm:inline-flex items-center gap-2 text-[#D4AF37]/75"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
              <path d="M5 0L10 5L5 10L0 5L5 0Z" fill="#D4AF37" />
            </svg>
            <span className="h-px w-10 bg-gradient-to-l from-transparent to-[#D4AF37]" />
          </span>
        </div>
      </div>

      {/* 2. Top Navigation Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-[#D4AF37]/25">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-xl sm:text-2xl font-bold tracking-[0.1em] text-[#033D30] whitespace-nowrap shrink-0"
          >
            MM MART
          </a>

          <nav
            aria-label="Homepage sections"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-700"
          >
            <a
              href="#heritage"
              className="hover:text-[#064E3B] hover:underline underline-offset-4 decoration-[#D4AF37] transition-colors whitespace-nowrap shrink-0"
            >
              Heritage
            </a>
            <a
              href="#journey"
              className="hover:text-[#064E3B] hover:underline underline-offset-4 decoration-[#D4AF37] transition-colors whitespace-nowrap shrink-0"
            >
              Journey
            </a>
            <a
              href="#values"
              className="hover:text-[#064E3B] hover:underline underline-offset-4 decoration-[#D4AF37] transition-colors whitespace-nowrap shrink-0"
            >
              Core Values
            </a>
            <a
              href="#vision"
              className="hover:text-[#064E3B] hover:underline underline-offset-4 decoration-[#D4AF37] transition-colors whitespace-nowrap shrink-0"
            >
              Vision
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenAdminPanel}
              title={isAuthenticated ? 'Return to Admin Panel' : 'Sign in to Admin Panel'}
              className="h-10 px-4 sm:px-5 rounded-lg bg-[#064E3B] border border-[#D4AF37]/60 text-white text-xs sm:text-sm font-semibold tracking-wide hover:bg-[#033D30] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#064E3B] focus-visible:ring-offset-2"
            >
              <Lock className="h-3.5 w-3.5 text-[#E6C767]" aria-hidden="true" />
              <span>ADMIN PANEL</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label={mobileNavOpen ? 'Close navigation links' : 'Open navigation links'}
              className="md:hidden h-10 w-10 rounded-lg border border-slate-200 flex items-center justify-center text-[#033D30] hover:bg-[#F8F5EC]"
            >
              {mobileNavOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <nav
            aria-label="Mobile homepage sections"
            className="md:hidden border-t border-[#D4AF37]/20 bg-[#F8F5EC] px-4 py-3 flex flex-col gap-2 text-sm font-medium text-[#033D30]"
          >
            <a
              href="#heritage"
              onClick={() => setMobileNavOpen(false)}
              className="py-2 px-2 rounded-md hover:bg-white"
            >
              Heritage
            </a>
            <a
              href="#journey"
              onClick={() => setMobileNavOpen(false)}
              className="py-2 px-2 rounded-md hover:bg-white"
            >
              Journey
            </a>
            <a
              href="#values"
              onClick={() => setMobileNavOpen(false)}
              className="py-2 px-2 rounded-md hover:bg-white"
            >
              Core Values
            </a>
            <a
              href="#vision"
              onClick={() => setMobileNavOpen(false)}
              className="py-2 px-2 rounded-md hover:bg-white"
            >
              Vision
            </a>
          </nav>
        )}
      </header>

      <main id="top" className="flex-1">
        {/* 3. MM Mart Brand Crest & Identity Banner */}
        <section
          aria-label="MM Mart Brand Identity"
          className="bg-[#F8F5EC] border-b border-[#D4AF37]/30 py-10 sm:py-12 px-4 sm:px-6 lg:px-8"
        >
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: EASE_SETTLE }}
            className="max-w-4xl mx-auto text-center space-y-5"
          >
            {/* Sophisticated Monogram Crest */}
            <div className="mx-auto w-20 h-20 rounded-2xl bg-[#033D30] border border-[#D4AF37]/70 flex items-center justify-center shadow-xs">
              <svg
                width="46"
                height="46"
                viewBox="0 0 46 46"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="2"
                  y="2"
                  width="42"
                  height="42"
                  rx="8"
                  stroke="#D4AF37"
                  strokeOpacity="0.45"
                  strokeWidth="1"
                />
                <path
                  d="M10 31V15L17.5 24.5L23 17.5L28.5 24.5L36 15V31"
                  stroke="#E6C767"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M14 34H32"
                  stroke="#D4AF37"
                  strokeOpacity="0.7"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              </svg>
            </div>

            <div className="space-y-2.5">
              <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-[0.12em] text-[#033D30]">
                MM MART
              </h1>
              <p className="text-xs sm:text-sm font-semibold tracking-[0.18em] text-[#064E3B]">
                A UNIT OF MUKESH KIRANA &amp; MK MART
              </p>
            </div>

            <div className="flex items-center justify-center gap-3 pt-1">
              <span className="h-px w-12 bg-[#D4AF37]/60" aria-hidden="true" />
              <p className="font-display italic text-lg sm:text-xl text-[#033D30]">
                &ldquo;Smart Shopping, Better Savings.&rdquo;
              </p>
              <span className="h-px w-12 bg-[#D4AF37]/60" aria-hidden="true" />
            </div>
          </motion.div>
        </section>

        {/* 4. Main Welcome Hero Section */}
        <section
          aria-label="Welcome to MM Mart"
          className="bg-white py-16 sm:py-24 px-4 sm:px-6 lg:px-8 border-b border-slate-100"
        >
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.08, ease: EASE_SETTLE }}
            className="max-w-5xl mx-auto text-center space-y-6"
          >
            <div className="inline-flex items-center justify-center gap-2 text-xs font-semibold tracking-[0.16em] text-[#8C6D1F]">
              <span>A NEW CHAPTER OF RETAIL EXCELLENCE</span>
            </div>

            <h2 className="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-[0.04em] text-[#033D30] text-balance leading-[1.12]">
              WELCOME TO MM MART
            </h2>

            <p className="font-display text-xl sm:text-2xl lg:text-3xl font-medium text-[#064E3B] text-balance max-w-3xl mx-auto leading-snug">
              &ldquo;Where Trust Begins, Relationships Grow, and the Future Takes Shape.&rdquo;
            </p>

            <div className="mx-auto h-px w-24 bg-[#D4AF37]/70" aria-hidden="true" />

            <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-3xl mx-auto">
              Built on the foundation of trust, dedication and years of customer relationships, MM
              Mart represents the next chapter of our retail journey. With the legacy of Mukesh
              Kirana &amp; MK Mart, we move forward with a vision of better shopping experiences,
              stronger relationships and continuous growth.
            </p>
          </motion.div>
        </section>

        {/* 5. Our Heritage Section */}
        <section
          id="heritage"
          aria-label="Our Heritage"
          className="bg-[#F8F5EC]/65 py-16 sm:py-24 px-4 sm:px-6 lg:px-8 border-b border-[#D4AF37]/25"
        >
          <div className="max-w-6xl mx-auto space-y-14">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.45, ease: EASE_SETTLE }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start"
            >
              <div className="lg:col-span-5 space-y-3">
                <p className="text-xs font-semibold tracking-[0.16em] text-[#8C6D1F]">
                  OUR HERITAGE
                </p>
                <h2 className="font-display text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-[0.03em] text-[#033D30] text-balance leading-tight">
                  OUR ROOTS. OUR PRIDE.
                </h2>
              </div>

              <div className="lg:col-span-7 space-y-4 text-base text-slate-700 leading-relaxed">
                <p>
                  Every successful journey begins with a foundation. MM Mart carries forward the
                  values, dedication and customer trust associated with Mukesh Kirana &amp; MK Mart.
                </p>
                <p>
                  What began with a commitment to serving customers continues to inspire our vision
                  for tomorrow.
                </p>
                <p className="font-medium text-[#033D30]">
                  We believe that a business is not built only through products and services, but
                  through trust, relationships and consistency.
                </p>
              </div>
            </motion.div>

            {/* Heritage Timeline Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {heritageMilestones.map((item, idx) => (
                <motion.article
                  key={item.step}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.45, delay: idx * 0.08, ease: EASE_SETTLE }}
                  className="rounded-xl bg-white border border-[#D4AF37]/35 p-6 sm:p-7 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-[#D4AF37]/20 pb-3">
                      <span className="font-mono text-xs font-semibold tracking-widest text-[#8C6D1F] tabular-nums">
                        {item.step}
                      </span>
                      <span className="text-xs font-semibold tracking-wide text-[#064E3B]">
                        {item.era}
                      </span>
                    </div>
                    <h3 className="font-display text-2xl font-semibold text-[#033D30]">
                      {item.title}
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">{item.summary}</p>
                  </div>
                </motion.article>
              ))}
            </div>
          </div>
        </section>

        {/* 6. Our Journey Towards the Future */}
        <section
          id="journey"
          aria-label="Our Journey Towards the Future"
          className="bg-white py-16 sm:py-24 px-4 sm:px-6 lg:px-8 border-b border-slate-100"
        >
          <div className="max-w-6xl mx-auto">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.5, ease: EASE_SETTLE }}
              className="rounded-2xl border border-[#D4AF37]/35 bg-[#F8F5EC]/50 p-7 sm:p-12 lg:p-14 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center"
            >
              <div className="lg:col-span-5 space-y-4">
                <p className="text-xs font-semibold tracking-[0.16em] text-[#8C6D1F]">
                  OUR JOURNEY TOWARDS THE FUTURE
                </p>
                <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-[0.03em] text-[#033D30] text-balance leading-tight">
                  A JOURNEY OF DREAMS, GROWTH &amp; EXCELLENCE
                </h2>
                <div className="h-px w-16 bg-[#D4AF37]" aria-hidden="true" />
              </div>

              <div className="lg:col-span-7 space-y-4 text-base text-slate-700 leading-relaxed">
                <p className="font-semibold text-[#033D30]">
                  Every big vision begins with a small step.
                </p>
                <p>
                  MM Mart is more than a name; it represents an ambition to grow, evolve and create
                  something meaningful for generations to come.
                </p>
                <p>
                  Our journey is driven by dedication, innovation, customer satisfaction and the
                  courage to dream bigger.
                </p>
                <p>Today is another beginning. Tomorrow holds greater possibilities.</p>
                <p className="font-display text-xl sm:text-2xl font-medium italic text-[#064E3B] pt-2">
                  We are building the future, one relationship at a time.
                </p>
              </div>
            </motion.div>
          </div>
        </section>

        {/* 7. Our Core Values */}
        <section
          id="values"
          aria-label="Our Core Values"
          className="bg-white py-16 sm:py-24 px-4 sm:px-6 lg:px-8 border-b border-slate-100"
        >
          <div className="max-w-6xl mx-auto space-y-12">
            <div className="text-center max-w-2xl mx-auto space-y-3">
              <p className="text-xs font-semibold tracking-[0.16em] text-[#8C6D1F]">
                OUR PRINCIPLES
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-[0.04em] text-[#033D30] text-balance">
                OUR CORE VALUES
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {coreValues.map((value, idx) => {
                const Icon = value.icon;
                return (
                  <motion.div
                    key={value.title}
                    initial={{ opacity: 0, y: 12 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.2 }}
                    transition={{ duration: 0.4, delay: idx * 0.06, ease: EASE_SETTLE }}
                    className="rounded-xl border border-[#D4AF37]/35 bg-[#F8F5EC]/40 p-6 space-y-4 flex flex-col justify-between"
                  >
                    <div className="space-y-4">
                      <div className="h-11 w-11 rounded-lg bg-[#064E3B] border border-[#D4AF37]/50 text-[#E6C767] flex items-center justify-center">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <h3 className="font-display text-xl font-bold tracking-[0.06em] text-[#033D30]">
                        {value.title}
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">{value.description}</p>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 8. Future Vision */}
        <section
          id="vision"
          aria-label="Future Vision"
          className="bg-[#033D30] border-t border-b border-[#D4AF37]/45 py-16 sm:py-24 px-4 sm:px-6 lg:px-8"
        >
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.5, ease: EASE_SETTLE }}
            className="max-w-4xl mx-auto text-center space-y-6"
          >
            <p className="text-xs font-semibold tracking-[0.18em] text-[#D4AF37]">
              LOOKING AHEAD
            </p>
            <h2 className="font-display text-3xl sm:text-5xl font-semibold tracking-[0.05em] text-[#E6C767] text-balance leading-tight">
              OUR VISION IS BIGGER THAN TODAY.
            </h2>
            <div className="mx-auto h-px w-20 bg-[#D4AF37]/60" aria-hidden="true" />
            <p className="text-base sm:text-lg text-[#F8F5EC]/90 leading-relaxed max-w-2xl mx-auto">
              Our ambition is to establish MM Mart as a trusted and growing retail identity,
              expanding opportunities, improving customer experiences and creating a legacy of
              excellence.
            </p>
          </motion.div>
        </section>
      </main>

      {/* 9. Footer */}
      <footer className="bg-[#022B22] text-[#F8F5EC] py-12 px-4 sm:px-6 lg:px-8 border-t border-[#D4AF37]/30">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="space-y-1.5">
            <div className="font-display text-2xl font-bold tracking-[0.1em] text-[#E6C767]">
              MM MART
            </div>
            <div className="text-xs font-semibold tracking-[0.14em] text-[#F8F5EC]/85">
              A UNIT OF MUKESH KIRANA &amp; MK MART
            </div>
            <div className="text-sm font-display italic text-[#D4AF37]">
              Smart Shopping, Better Savings.
            </div>
          </div>

          <div className="space-y-2 md:text-right">
            <p className="text-xs sm:text-sm text-[#F8F5EC]/80">
              Built on Trust. Driven by Vision. Growing Towards Tomorrow.
            </p>
            <div>
              <button
                type="button"
                onClick={onOpenAdminPanel}
                className="text-xs font-semibold text-[#E6C767] hover:underline underline-offset-4"
              >
                Admin Panel Access
              </button>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
