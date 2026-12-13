import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Sparkles,
  Heart,
  Video,
  Globe,
  EyeOff,
  RotateCcw,
  Star,
  Zap,
  Check,
  ChevronDown,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';

const FEATURES = [
  {
    icon: Heart,
    title: 'Unlimited Likes & Rewinds',
    desc: 'Never hit a daily paywall. Like freely and undo accidental passes anytime.',
  },
  {
    icon: Star,
    title: 'See Who Likes You & Super Likes',
    desc: 'View every admirer immediately and send standout Super Likes for free.',
  },
  {
    icon: Globe,
    title: 'Passport Across Cities',
    desc: 'Connect across Dhaka, Chattogram, Sylhet, or anywhere in the world before you travel.',
  },
  {
    icon: Video,
    title: 'Encrypted Video Calling',
    desc: 'Meet safely face-to-face over WebRTC video before sharing personal phone numbers.',
  },
  {
    icon: EyeOff,
    title: 'Incognito & Privacy Controls',
    desc: 'Hide your age, hide distance, or browse incognito so only people you like can see you.',
  },
  {
    icon: Zap,
    title: 'Boost & Top Picks',
    desc: 'Highlight your profile during peak hours and explore curated compatibility picks.',
  },
];

const FAQS = [
  {
    q: 'Are all premium-style features really free on Aalo?',
    a: 'Yes. Unlimited likes, rewinds, seeing who liked you, Super Likes, Boost, Passport, Top Picks, Incognito mode, read receipts, and video calling are free for every verified adult user.',
  },
  {
    q: 'Who can join Aalo?',
    a: 'Aalo is strictly for adults aged 18 and above. Age is validated server-side, and underage accounts are automatically restricted.',
  },
  {
    q: 'How does Aalo protect my location and photos?',
    a: 'We never expose exact GPS coordinates publicly, strip EXIF/GPS metadata from uploaded photos, and serve private media using short-lived signed URLs.',
  },
  {
    q: 'Is my identity verified when I verify my email?',
    a: 'Email verification confirms your email address only. Profiles earn a Verified Badge only after completing selfie verification reviewed by our moderation team.',
  },
];

export const LandingPage: React.FC = () => {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="min-h-screen bg-white text-[#202124]">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-white/85 backdrop-blur-md border-b border-slate-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link to="/" aria-label="Aalo Home">
            <BrandLogo />
          </Link>
          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600">
            <a href="#features" className="hover:text-[#FF4D78] transition-colors">Features</a>
            <a href="#how-it-works" className="hover:text-[#FF4D78] transition-colors">How it works</a>
            <a href="#safety" className="hover:text-[#FF4D78] transition-colors">Safety</a>
            <a href="#faq" className="hover:text-[#FF4D78] transition-colors">FAQ</a>
          </nav>
          <div className="flex items-center gap-3">
            <Link
              to="/login"
              className="px-4 py-2 text-sm font-semibold text-[#202124] hover:text-[#FF4D78] transition-colors"
            >
              Log in
            </Link>
            <Link
              to="/register"
              className="px-5 py-2.5 rounded-full text-sm font-semibold text-white gradient-brand shadow-md shadow-[#FF4D78]/25 hover:opacity-95 transition-opacity"
            >
              Create Account
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden pt-16 pb-24 sm:pt-24 sm:pb-32">
        <div className="absolute inset-0 gradient-brand-soft -z-10" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid lg:grid-cols-2 gap-12 items-center">
          <div>
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-rose-200 text-xs font-semibold text-[#FF4D78] shadow-sm mb-6">
              <Sparkles className="w-3.5 h-3.5" />
              Launching in Bangladesh • All Features Free Forever
            </span>
            <h1 className="font-display text-4xl sm:text-6xl font-extrabold tracking-tight text-[#202124] leading-[1.08]">
              Meaningful connections,{' '}
              <span className="bg-gradient-to-r from-[#FF4D78] to-[#8B5CF6] bg-clip-text text-transparent">
                without paywalls.
              </span>
            </h1>
            <p className="mt-6 text-lg text-slate-600 max-w-xl leading-relaxed">
              Meet genuine adults near you or across the globe. Enjoy unlimited likes, rewinds,
              Super Likes, Passport, Incognito mode, and private video calls — built with
              database-level privacy from day one.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 px-7 py-3.5 rounded-full text-base font-semibold text-white gradient-brand shadow-lg shadow-[#FF4D78]/30 hover:opacity-95 transition-all"
              >
                Start Free Today
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 px-7 py-3.5 rounded-full text-base font-semibold bg-white border border-slate-200 text-[#202124] hover:border-slate-300 transition-colors"
              >
                Sign In
              </Link>
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-6 text-xs font-medium text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-4 h-4 text-emerald-500" /> 18+ Adults Only
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-4 h-4 text-emerald-500" /> EXIF GPS Stripped
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-4 h-4 text-emerald-500" /> Zero Subscriptions
              </span>
            </div>
          </div>

          {/* Interactive Product Preview Card */}
          <div className="relative mx-auto w-full max-w-sm">
            <div className="rounded-3xl bg-white p-4 shadow-2xl border border-slate-100">
              <div className="relative h-96 rounded-2xl overflow-hidden bg-gradient-to-br from-rose-400 via-fuchsia-500 to-violet-600 flex flex-col justify-end p-6 text-white">
                <div className="absolute top-4 right-4 px-3 py-1 rounded-full bg-white/20 backdrop-blur-md text-xs font-semibold flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> Selfie Verified
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-baseline gap-2">
                    <h2 className="font-display text-2xl font-bold">Dhaka & Beyond</h2>
                  </div>
                  <p className="text-sm text-white/90">
                    Real profiles, mutual respect, and full control over who sees you.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <span className="px-2.5 py-1 rounded-full bg-white/20 text-xs">Specialty Coffee</span>
                    <span className="px-2.5 py-1 rounded-full bg-white/20 text-xs">Photography</span>
                    <span className="px-2.5 py-1 rounded-full bg-white/20 text-xs">Long-term</span>
                  </div>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-center gap-4">
                <span className="w-11 h-11 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center shadow-sm">
                  <RotateCcw className="w-5 h-5" />
                </span>
                <span className="w-13 h-13 rounded-full bg-rose-50 text-[#FF4D78] flex items-center justify-center shadow-sm">
                  <Heart className="w-6 h-6" />
                </span>
                <span className="w-11 h-11 rounded-full bg-violet-50 text-[#8B5CF6] flex items-center justify-center shadow-sm">
                  <Star className="w-5 h-5" />
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="py-20 bg-[#F8FAFC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="font-display text-3xl sm:text-4xl font-bold">
              Every premium feature, unlocked for everyone
            </h2>
            <p className="mt-3 text-slate-600">
              No coins, no tiers, no hidden locks. Just honest tools designed to help you connect.
            </p>
          </div>
          <div className="mt-14 grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {FEATURES.map((f) => (
              <div
                key={f.title}
                className="rounded-2xl bg-white p-6 border border-slate-100 shadow-sm hover:shadow-md transition-shadow"
              >
                <div className="w-11 h-11 rounded-xl gradient-brand-soft text-[#FF4D78] flex items-center justify-center mb-4">
                  <f.icon className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg font-bold">{f.title}</h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it Works */}
      <section id="how-it-works" className="py-20 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6">
          <h2 className="font-display text-3xl font-bold text-center">How Aalo Works</h2>
          <div className="mt-12 grid md:grid-cols-3 gap-8">
            {[
              { step: '01', title: 'Verify & Personalize', desc: 'Confirm you are 18+, verify your email, and build an authentic profile with interests.' },
              { step: '02', title: 'Discover & Match', desc: 'Swipe with zero limits, filter by what matters, or use Passport to explore new cities.' },
              { step: '03', title: 'Chat & Video Call', desc: 'Message in real time with read receipts, share photos safely, or start a WebRTC video call.' },
            ].map((item) => (
              <div key={item.step} className="relative p-6 rounded-2xl border border-slate-100 bg-slate-50/50">
                <span className="font-display text-3xl font-extrabold text-[#FF4D78]/25">{item.step}</span>
                <h3 className="mt-2 font-display text-lg font-bold">{item.title}</h3>
                <p className="mt-2 text-sm text-slate-600">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Safety & Privacy */}
      <section id="safety" className="py-20 bg-[#111827] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid lg:grid-cols-2 gap-12 items-center">
          <div>
            <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#FF4D78]">
              <Lock className="w-4 h-4" /> Safety & Privacy First
            </span>
            <h2 className="mt-3 font-display text-3xl sm:text-4xl font-bold">
              Built with real database security, not marketing promises.
            </h2>
            <p className="mt-4 text-slate-300 leading-relaxed">
              Every message, match, and photo is protected by PostgreSQL Row Level Security,
              server-side EXIF stripping, and strict anti-abuse controls.
            </p>
            <div className="mt-6">
              <Link
                to="/safety"
                className="inline-flex items-center gap-2 text-sm font-semibold text-[#FF4D78] hover:underline"
              >
                Read our Safety & Moderation Standards <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            {[
              { title: 'Selfie Verification', desc: 'Optional pose-matched selfie review by moderators.' },
              { title: 'One-Tap Block & Report', desc: 'Immediately sever contact and alert our safety queue.' },
              { title: 'Zero GPS Leaks', desc: 'Fuzzy city-level coordinates only; EXIF data stripped.' },
              { title: 'Full Account Deletion', desc: 'Delete your profile, messages, and stored photos anytime.' },
            ].map((card) => (
              <div key={card.title} className="p-5 rounded-2xl bg-white/5 border border-white/10">
                <h3 className="font-semibold text-white">{card.title}</h3>
                <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">{card.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-20 bg-white">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <h2 className="font-display text-3xl font-bold text-center">Frequently Asked Questions</h2>
          <div className="mt-10 space-y-3">
            {FAQS.map((item, idx) => (
              <div key={item.q} className="rounded-2xl border border-slate-200 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full px-6 py-4 text-left flex items-center justify-between font-semibold text-[#202124] hover:bg-slate-50"
                >
                  <span>{item.q}</span>
                  <ChevronDown className={`w-4 h-4 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
                </button>
                {openFaq === idx && (
                  <div className="px-6 pb-4 text-sm text-slate-600 leading-relaxed">{item.a}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-100 py-12 bg-[#F8FAFC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-6">
          <BrandLogo size="sm" />
          <div className="flex flex-wrap items-center gap-6 text-sm text-slate-600">
            <Link to="/privacy" className="hover:text-[#FF4D78]">Privacy Policy</Link>
            <Link to="/terms" className="hover:text-[#FF4D78]">Terms of Service</Link>
            <Link to="/safety" className="hover:text-[#FF4D78]">Safety</Link>
            <Link to="/contact" className="hover:text-[#FF4D78]">Contact</Link>
          </div>
          <p className="text-xs text-slate-500">© {new Date().getFullYear()} Aalo. Adults 18+ only.</p>
        </div>
      </footer>
    </div>
  );
};
