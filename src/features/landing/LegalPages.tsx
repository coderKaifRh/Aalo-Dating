import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';

const LegalShell: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="min-h-screen bg-[#F8FAFC]">
    <header className="bg-white border-b border-slate-100">
      <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
        <Link to="/"><BrandLogo size="sm" /></Link>
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#FF4D78]">
          <ArrowLeft className="w-4 h-4" /> Back to Home
        </Link>
      </div>
    </header>
    <main className="max-w-3xl mx-auto px-4 py-12">
      <div className="bg-white rounded-3xl p-8 border border-slate-100 shadow-sm">
        <h1 className="font-display text-3xl font-bold text-[#202124]">{title}</h1>
        <div className="mt-6 space-y-4 text-sm text-slate-600 leading-relaxed">{children}</div>
      </div>
    </main>
  </div>
);

export const PrivacyPolicyPage: React.FC = () => (
  <LegalShell title="Privacy Policy">
    <p>Aalo collects only the information needed to operate a safe, adult-only (18+) dating platform.</p>
    <h2 className="font-semibold text-[#202124] text-base pt-2">1. Location & Metadata Protection</h2>
    <p>Exact GPS coordinates are never stored in public profile fields. Uploaded photos have EXIF metadata (including GPS tags) stripped before storage, and private media is accessed through short-lived signed URLs.</p>
    <h2 className="font-semibold text-[#202124] text-base pt-2">2. Biometric &amp; Selfie Verification Privacy</h2>
    <p>Selfie verification is optional and requires your explicit consent before processing. Submitted verification videos are encrypted at rest with AES-256-GCM in private storage, processed solely for liveness detection and profile photo matching, and automatically purged within 24 hours. Facial embeddings are never made public, never used for advertising or cross-service identification, and you can delete your verification records at any time from Settings or Profile.</p>
    <h2 className="font-semibold text-[#202124] text-base pt-2">3. Account Deletion</h2>
    <p>You may permanently delete your account from Settings at any time. Deletion removes your profile, matches, messages, and stored photos.</p>
  </LegalShell>
);

export const TermsPage: React.FC = () => (
  <LegalShell title="Terms of Service">
    <p>By creating an Aalo account, you confirm that you are at least 18 years of age and legally permitted to use dating services in your jurisdiction.</p>
    <h2 className="font-semibold text-[#202124] text-base pt-2">Community Conduct</h2>
    <p>Harassment, impersonation, spam, solicitation, non-consensual explicit content, and underage use are strictly prohibited and result in immediate suspension or permanent ban.</p>
  </LegalShell>
);

export const SafetyPage: React.FC = () => (
  <LegalShell title="Safety Center">
    <p>Your safety is core to Aalo. Never share financial details, passwords, or OTP codes with anyone you meet online.</p>
    <ul className="list-disc pl-5 space-y-2">
      <li>Keep conversations inside Aalo&apos;s built-in chat until you feel comfortable sharing personal details.</li>
      <li>Meet in public places in Dhaka, Chattogram, or your city for first meetings and inform a trusted friend.</li>
      <li>Use the Block and Report tools on any profile or message to sever contact immediately.</li>
    </ul>
  </LegalShell>
);

export const ContactPage: React.FC = () => (
  <LegalShell title="Contact & Support">
    <p>Need help with your account, moderation appeal, or a privacy request?</p>
    <p>Signed-in users can submit safety reports directly inside the app. For general inquiries, privacy requests, or legal notices, contact our support team at <span className="font-medium text-[#202124]">support@aalo.app</span>.</p>
  </LegalShell>
);
