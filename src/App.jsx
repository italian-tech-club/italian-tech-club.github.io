import React, { useEffect, useState } from 'react';
import { Routes, Route, useLocation } from 'react-router-dom';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import About from './components/About';
import Activities from './components/Activities';
import Events from './components/Events';
import Team from './components/Team';
import Contact from './components/Contact';
import Footer from './components/Footer';
import CoFounderMatching from './components/CoFounderMatching';
import CoFounderProfiles from './components/CoFounderProfiles';
import NotFound from './components/NotFound';
import WhatsAppRedirect from './components/WhatsAppRedirect';
import WhatsAppQR from './components/WhatsAppQR';
import MatchingQR from './components/MatchingQR';
import AllEvents from './components/AllEvents';
import Sponsor from './components/Sponsor';
import SponsorPage from './components/SponsorPage';
import AdminEvents from './components/AdminEvents';
import CommunityTeaser from './components/CommunityTeaser';
import Community from './components/Community';
import CommunityJoin from './components/CommunityJoin';
import CommunityManage from './components/CommunityManage';
import CommunityConnect from './components/CommunityConnect';
import MemberCard from './components/MemberCard';
// Not PrivacyPolicy.jsx: Brave Shields blocks that file URL in dev and the app goes blank.
import PrivacyPolicy from './components/Privacy';
import TermsOfService from './components/TermsOfService';
import PartnersTeaser from './components/PartnersTeaser';
import Partners from './components/Partners';
import PartnerDetail from './components/PartnerDetail';
import CommunityPerks from './components/CommunityPerks';
import Jobs, { JobLink } from './components/Jobs';
import JobForm from './components/JobForm';
import BenefitVerify from './components/BenefitVerify';
import Ecosystem from './components/Ecosystem';
import EcosystemAbout from './components/EcosystemAbout';
import I4Page from './components/I4Page';
import Unsubscribe from './components/Unsubscribe';
import { FIRST_ORDER } from './lib/orders';
import { registerAgentTools } from './lib/agentTools';
import './components/home.css';

// Homepage component with all sections.
const HomePage = () => {
  // Picked in "What are you hungry for?", printed again on the receipt at the end.
  const [picked, setPicked] = useState(FIRST_ORDER);

  useEffect(() => {
    // Handle hash navigation on load
    if (window.location.hash) {
      const id = window.location.hash.substring(1);
      setTimeout(() => {
        const element = document.getElementById(id);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth' });
        }
      }, 100); // Small delay to ensure DOM is ready
    }
  }, []);

  return (
    <div className="min-h-screen bg-white font-display selection:bg-itc-green selection:text-white dark:bg-slate-950">
      <Navbar />
      <main>
        <Hero />
        <About />
        <Activities picked={picked} onPick={setPicked} />
        <Events />
        <CommunityTeaser />
        <Team />
        <PartnersTeaser />
        <Sponsor />
        <Contact picked={picked} />
      </main>
      <Footer />
    </div>
  );
};

function App() {
  const location = useLocation();

  // Scroll to top on route change
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  useEffect(() => registerAgentTools(), []);

  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/cofounder-matching" element={<CoFounderMatching />} />
      <Route path="/cofounders" element={<CoFounderProfiles />} />
      <Route path="/whatsapp" element={<WhatsAppRedirect />} />
      <Route path="/qr" element={<WhatsAppQR />} />
      <Route path="/matching-qr" element={<MatchingQR />} />
      <Route path="/events" element={<AllEvents />} />
      <Route path="/community" element={<Community />} />
      <Route path="/community/join" element={<CommunityJoin />} />
      <Route path="/community/manage" element={<CommunityManage />} />
      <Route path="/community/connect" element={<CommunityConnect />} />
      <Route path="/community/perks" element={<CommunityPerks />} />
      <Route path="/community/jobs" element={<Jobs />} />
      <Route path="/community/jobs/new" element={<JobForm />} />
      <Route path="/community/jobs/:id" element={<JobLink />} />
      <Route path="/community/jobs/:id/edit" element={<JobForm />} />
      <Route path="/m/:slug" element={<MemberCard />} />
      <Route path="/partners" element={<Partners />} />
      <Route path="/partners/:slug" element={<PartnerDetail />} />
      <Route path="/verify" element={<BenefitVerify />} />
      {/* Opt-out target of every marketing email. */}
      <Route path="/unsubscribe" element={<Unsubscribe />} />
      {/* Unlisted on purpose: reachable by URL, absent from nav and homepage. */}
      <Route path="/ecosystem" element={<Ecosystem />} />
      <Route path="/ecosystem/about" element={<EcosystemAbout />} />
      <Route path="/i4" element={<I4Page />} />
      <Route path="/sponsor" element={<SponsorPage />} />
      <Route path="/privacy" element={<PrivacyPolicy />} />
      <Route path="/terms" element={<TermsOfService />} />
      <Route path="/admin" element={<AdminEvents />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

export default App;
