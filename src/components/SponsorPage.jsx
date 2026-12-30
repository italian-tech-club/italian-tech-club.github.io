import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Megaphone, MapPin, Gift, Repeat, UtensilsCrossed } from 'lucide-react';
import Page, { Notice } from './Page';

const API_URL = import.meta.env.VITE_API_URL || '';

const SPONSORSHIP_OPTIONS = [
  { value: 'event', label: 'Sponsor an event', icon: Megaphone },
  { value: 'venue', label: 'Provide a venue', icon: MapPin },
  { value: 'food-drinks', label: 'Food & drinks', icon: UtensilsCrossed },
  { value: 'prizes', label: 'Prizes / swag', icon: Gift },
  { value: 'recurring', label: 'Recurring partnership', icon: Repeat },
];

const PERKS = [
  'Brand visibility with 500+ Italian tech professionals in NYC',
  'Speaking opportunities at our events',
  'Direct access to founders, investors, and engineers',
  'Logo on event materials and our website',
];

const SponsorPage = () => {
  const [formData, setFormData] = useState({
    companyName: '',
    contactName: '',
    email: '',
    website: '',
    sponsorshipTypes: ['event'],
    message: '',
  });
  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors(prev => ({ ...prev, [name]: null }));
  };

  const validateForm = () => {
    const newErrors = {};
    if (!formData.companyName.trim()) newErrors.companyName = 'Company name is required';
    if (!formData.contactName.trim()) newErrors.contactName = 'Contact name is required';
    if (!formData.email.trim()) newErrors.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = 'Please enter a valid email';
    }
    if (!formData.message.trim()) newErrors.message = 'Tell us a bit about your idea';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError(null);
    if (!validateForm()) return;

    setIsSubmitting(true);
    try {
      const website = formData.website.trim();
      const payload = {
        ...formData,
        // Accept bare domains like "acme.com"
        website: website && !/^https?:\/\//i.test(website) ? `https://${website}` : website,
      };
      const response = await fetch(`${API_URL}/api/sponsor/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || 'Failed to submit inquiry');
      }
      setSubmitSuccess(true);
    } catch (error) {
      console.error('Sponsor inquiry error:', error);
      setSubmitError(error.message || 'Something went wrong. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputClasses = (field) => `field ${errors[field] ? 'field-wrong' : ''}`;

  if (submitSuccess) {
    return (
      <Page tone="orange">
        <Notice as="h1" dish="spritz" title="Grazie!" actions={<Link to="/" className="btn-ink">Back to the homepage</Link>}>
          We received your inquiry and will get back to you at <strong>{formData.email}</strong> soon.
        </Notice>
      </Page>
    );
  }

  return (
    <Page
      tone="orange"
      dish="spritz"
      title="Sponsor an ITC event"
      lead="Put your company in front of the Italian tech community in New York, at an aperitivo, a tech talk or a demo day."
    >
      <div className="grid items-start gap-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20">
        <div>
          <img
            src="/images/home/sponsor.webp"
            alt="A full room listening to a speaker at the Italian Job tech talk"
            className="aspect-[4/3] w-full object-cover"
          />
          <h2 className="panel-title mt-10">What you get</h2>
          <ul className="mt-5 border-t-[3px] border-slate-900 dark:border-slate-300">
            {PERKS.map((perk) => (
              <li key={perk} className="border-b-[3px] border-slate-900 py-4 text-lg font-semibold dark:border-slate-300">{perk}</li>
            ))}
          </ul>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <h2 className="panel-title mb-2">Tell us about it</h2>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="mb-2 block font-semibold">Company *</label>
              <input
                type="text"
                name="companyName"
                value={formData.companyName}
                onChange={handleInputChange}
                className={inputClasses('companyName')}
                placeholder="Acme Inc."
              />
              {errors.companyName && <p className="mt-1 text-sm font-semibold text-itc-red dark:text-red-400">{errors.companyName}</p>}
            </div>
            <div>
              <label className="mb-2 block font-semibold">Your name *</label>
              <input
                type="text"
                name="contactName"
                value={formData.contactName}
                onChange={handleInputChange}
                className={inputClasses('contactName')}
                placeholder="Mario Rossi"
              />
              {errors.contactName && <p className="mt-1 text-sm font-semibold text-itc-red dark:text-red-400">{errors.contactName}</p>}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="mb-2 block font-semibold">Work email *</label>
              <input
                type="email"
                name="email"
                value={formData.email}
                onChange={handleInputChange}
                className={inputClasses('email')}
                placeholder="mario@acme.com"
              />
              {errors.email && <p className="mt-1 text-sm font-semibold text-itc-red dark:text-red-400">{errors.email}</p>}
            </div>
            <div>
              <label className="mb-2 block font-semibold">Website</label>
              <input
                type="text"
                name="website"
                value={formData.website}
                onChange={handleInputChange}
                className={inputClasses('website')}
                placeholder="acme.com"
              />
            </div>
          </div>

          <div>
            <label className="mb-2 block font-semibold">How would you like to collaborate? <span className="font-normal text-slate-600 dark:text-slate-300">(select all that apply)</span></label>
            <div className="flex flex-wrap gap-2">
              {SPONSORSHIP_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = formData.sponsorshipTypes.includes(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setFormData(prev => ({
                      ...prev,
                      sponsorshipTypes: selected
                        ? prev.sponsorshipTypes.filter(v => v !== option.value)
                        : [...prev.sponsorshipTypes, option.value],
                    }))}
                    className={`pick ${selected ? 'pick-on' : ''}`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-2 block font-semibold">Message *</label>
            <textarea
              name="message"
              value={formData.message}
              onChange={handleInputChange}
              rows={4}
              maxLength={2000}
              className={`${inputClasses('message')} resize-none`}
              placeholder="Tell us about your company and how you'd like to collaborate with the Italian Tech Club..."
            />
            {errors.message && <p className="mt-1 text-sm font-semibold text-itc-red dark:text-red-400">{errors.message}</p>}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-ink w-full"
          >
            {isSubmitting ? (
              <>
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Sending...
              </>
            ) : (
              <>
                Send your inquiry
              </>
            )}
          </button>

          {submitError && (
            <div className="p-4 bg-red-50 dark:bg-red-900/20 border-2 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm flex items-start gap-2">
              <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          <p className="text-center text-sm text-slate-600 dark:text-slate-300">
            Your inquiry goes straight to ciao@italiantechclubnyc.com
          </p>
        </form>
      </div>
    </Page>
  );
};

export default SponsorPage;
