import React, { useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Upload, Linkedin, Check, AlertCircle, X } from 'lucide-react';
import ImageCropper from './ImageCropper';
import Page, { Notice } from './Page';
import { MEMBER_FORM_URL } from '../config';
import { ROLE_OPTIONS, LOOKING_FOR_OPTIONS } from '../lib/communityOptions';

const PROFILE_PIC_SIZE = 800;
const MAX_FILE_SIZE_MB = 5;
const API_URL = import.meta.env.VITE_API_URL || '';

const CommunityJoin = () => {
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    linkedIn: '',
    profession: '',
    company: '',
    bio: '',
    roles: [],
    lookingFor: [],
    profilePic: null,
    profilePicPreview: null,
    membershipFormCompleted: false,
    agreedToTerms: false,
  });
  // Referral code from an invite link (/community/join?ref=<code>)
  const [refCode] = useState(() => new URLSearchParams(window.location.search).get('ref') || '');

  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [showCropper, setShowCropper] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const fileInputRef = useRef(null);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors(prev => ({ ...prev, [name]: null }));
  };

  const toggleIn = (field) => (value) => setFormData(prev => {
    const current = prev[field];
    return {
      ...prev,
      [field]: current.includes(value) ? current.filter(v => v !== value) : [...current, value],
    };
  });

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setErrors(prev => ({ ...prev, profilePic: 'Please upload an image file' }));
      return;
    }

    if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
      setErrors(prev => ({ ...prev, profilePic: `File size must be under ${MAX_FILE_SIZE_MB}MB` }));
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        if (img.width < PROFILE_PIC_SIZE || img.height < PROFILE_PIC_SIZE) {
          setErrors(prev => ({
            ...prev,
            profilePic: `Image must be at least ${PROFILE_PIC_SIZE}x${PROFILE_PIC_SIZE}px (yours is ${img.width}x${img.height}px)`,
          }));
          return;
        }
        setSelectedFile(file);
        setShowCropper(true);
        setErrors(prev => ({ ...prev, profilePic: null }));
      };
      img.src = event.target?.result;
    };
    reader.readAsDataURL(file);
  };

  const removeProfilePic = () => {
    setFormData(prev => ({ ...prev, profilePic: null, profilePicPreview: null }));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCropComplete = (croppedImageBase64) => {
    setFormData(prev => ({
      ...prev,
      profilePic: croppedImageBase64,
      profilePicPreview: croppedImageBase64,
    }));
    setShowCropper(false);
    setSelectedFile(null);
  };

  const handleCropCancel = () => {
    setShowCropper(false);
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const validateForm = () => {
    const newErrors = {};
    if (!formData.firstName.trim()) newErrors.firstName = 'First name is required';
    if (!formData.lastName.trim()) newErrors.lastName = 'Last name is required';
    if (!formData.email.trim()) newErrors.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = 'Please enter a valid email';
    }
    if (!formData.linkedIn.trim()) newErrors.linkedIn = 'LinkedIn profile is required';
    if (!formData.profession.trim()) newErrors.profession = 'Profession is required';
    if (!formData.profilePic) newErrors.profilePic = 'Profile picture is required';
    if (!formData.membershipFormCompleted) newErrors.membershipFormCompleted = 'Please confirm you completed the membership application form';
    if (!formData.agreedToTerms) newErrors.agreedToTerms = 'Please agree to the Terms of Service and Privacy Policy';

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError(null);

    if (!validateForm()) {
      const firstError = document.querySelector('.error-field');
      firstError?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setIsSubmitting(true);

    try {
      const linkedIn = formData.linkedIn.trim();
      const payload = {
        firstName: formData.firstName,
        lastName: formData.lastName,
        email: formData.email,
        // Accept bare "linkedin.com/in/..." without a scheme
        linkedIn: /^https?:\/\//i.test(linkedIn) ? linkedIn : `https://${linkedIn}`,
        profilePic: formData.profilePicPreview,
        profession: formData.profession,
        company: formData.company,
        bio: formData.bio,
        roles: formData.roles,
        lookingFor: formData.lookingFor,
        ...(refCode ? { ref: refCode } : {}),
      };

      const response = await fetch(`${API_URL}/api/community/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Failed to submit profile');
      }

      setSubmitSuccess(true);
    } catch (error) {
      console.error('Submission error:', error);
      setSubmitError(error.message || 'Something went wrong. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputClasses = (field) => `field ${errors[field] ? 'field-wrong' : ''}`;

  if (submitSuccess) {
    return (
      <Page tone="green">
        <Notice as="h1" title="Almost there" actions={<Link to="/community" className="btn-ink">Meet the community</Link>}>
          <p>Check your email and click the verification link. Our team then reviews your profile, and you go live once it's approved.</p>
          <p className="mt-4">
            Haven't filled in the membership application yet?{' '}
            <a href={MEMBER_FORM_URL} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">Complete it here</a>.
            It speeds up approval.
          </p>
        </Notice>
      </Page>
    );
  }

  return (
    <Page
      tone="green"
      dish="tiramisu"
      title="Join the community"
      lead="Create your member profile so others in the club can find you and connect on LinkedIn."
    >
      {/* Image Cropper Modal */}
      {showCropper && selectedFile && (
        <ImageCropper
          imageFile={selectedFile}
          onCropComplete={handleCropComplete}
          onCancel={handleCropCancel}
          outputSize={PROFILE_PIC_SIZE}
        />
      )}


      <div className="grid items-start gap-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:gap-20">
        <aside className="lg:sticky lg:top-8">
          {refCode && (
            <p className="mb-8 flex items-start gap-2 bg-[#ffd23f] p-4 font-semibold text-slate-900">
              <Check className="mt-0.5 h-5 w-5 flex-shrink-0" /> A member invited you, so your application is fast-tracked.
            </p>
          )}

          <div className="panel">
            <h2 className="panel-title mb-5">How joining works</h2>
            <ol className="list-inside list-decimal space-y-2 text-lg">
              <li>Complete the ITC membership application form.</li>
              <li>Create your profile below and verify your email.</li>
              <li>Our team reviews it, and you're live.</li>
            </ol>
            <a
              href={MEMBER_FORM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ink btn-small mt-4"
            >
              Open the membership form
            </a>

            {/* First blocker: confirm the membership form is done before applying */}
            <div className={`mt-5 border-2 p-4 ${errors.membershipFormCompleted ? 'border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-900/20 error-field' : 'border-slate-900 dark:border-slate-500'}`}>
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.membershipFormCompleted}
                  onChange={(e) => {
                    setFormData(prev => ({ ...prev, membershipFormCompleted: e.target.checked }));
                    if (errors.membershipFormCompleted) setErrors(prev => ({ ...prev, membershipFormCompleted: null }));
                  }}
                  className="mt-0.5 w-5 h-5 flex-shrink-0 rounded border-slate-900 dark:border-slate-500 text-itc-basil dark:text-emerald-400 focus:ring-itc-green/30 accent-itc-green"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300">
                  I've already completed the membership application form above. *
                </span>
              </label>
              {errors.membershipFormCompleted && (
                <p className="mt-2 text-sm font-semibold text-itc-red dark:text-red-400 flex items-center gap-1">
                  <AlertCircle className="w-4 h-4" /> {errors.membershipFormCompleted}
                </p>
              )}
            </div>

            <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">
              Already a member?{' '}
              <Link to="/community/manage" className="text-itc-basil dark:text-emerald-400 font-medium hover:underline">
                Claim your existing profile
              </Link>{' '}instead.
            </p>
          </div>
        </aside>

        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-14"
        >
          {/* Profile Picture */}
          <div className="panel">
            <h2 className="panel-title mb-2">
              Your photo
            </h2>
            <p className="text-slate-600 dark:text-slate-300 text-sm mb-6">
              Upload a clear photo of yourself. Minimum {PROFILE_PIC_SIZE}x{PROFILE_PIC_SIZE}px, max {MAX_FILE_SIZE_MB}MB.
            </p>

            <div className={`relative ${errors.profilePic ? 'error-field' : ''}`}>
              {formData.profilePicPreview ? (
                <div className="relative w-40 h-40 mx-auto">
                  <img
                    src={formData.profilePicPreview}
                    alt="Profile preview"
                    className="w-full h-full object-cover "
                  />
                  <button
                    type="button"
                    onClick={removeProfilePic}
                    className="absolute -top-2 -right-2 w-8 h-8 bg-red-500 text-white rounded-full flex items-center justify-center hover:bg-red-600 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center w-full h-48 border-2 border-dashed border-slate-900 dark:border-slate-500 cursor-pointer hover:border-itc-green dark:hover:border-itc-green hover:bg-itc-green/5 dark:hover:bg-itc-green/10 transition-colors">
                  <Upload className="w-10 h-10 text-slate-600 dark:text-slate-300 mb-3" />
                  <span className="text-slate-700 dark:text-slate-300 font-medium">Click to upload</span>
                  <span className="text-slate-600 dark:text-slate-300 text-sm mt-1">PNG, JPG up to {MAX_FILE_SIZE_MB}MB</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              )}
              {errors.profilePic && (
                <p className="mt-3 text-sm font-semibold text-itc-red dark:text-red-400 text-center flex items-center justify-center gap-1">
                  <AlertCircle className="w-4 h-4" /> {errors.profilePic}
                </p>
              )}
            </div>
          </div>

          {/* Basic Info */}
          <div className="panel">
            <h2 className="panel-title mb-6">
              About you
            </h2>

            <div className="grid sm:grid-cols-2 gap-4 mb-4">
              <div className={errors.firstName ? 'error-field' : ''}>
                <label className="mb-2 block font-semibold">First name *</label>
                <input
                  type="text"
                  name="firstName"
                  value={formData.firstName}
                  onChange={handleInputChange}
                  className={inputClasses('firstName')}
                  placeholder="Mario"
                />
                {errors.firstName && <p className="mt-1 text-sm font-semibold text-itc-red dark:text-red-400">{errors.firstName}</p>}
              </div>

              <div className={errors.lastName ? 'error-field' : ''}>
                <label className="mb-2 block font-semibold">Last name *</label>
                <input
                  type="text"
                  name="lastName"
                  value={formData.lastName}
                  onChange={handleInputChange}
                  className={inputClasses('lastName')}
                  placeholder="Rossi"
                />
                {errors.lastName && <p className="mt-1 text-sm font-semibold text-itc-red dark:text-red-400">{errors.lastName}</p>}
              </div>
            </div>

            <div className={`mb-4 ${errors.email ? 'error-field' : ''}`}>
              <label className="mb-2 block font-semibold">Email *</label>
              <input
                type="email"
                name="email"
                value={formData.email}
                onChange={handleInputChange}
                className={inputClasses('email')}
                placeholder="mario@example.com"
              />
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Never shown publicly — only used to manage your profile.</p>
              {errors.email && <p className="mt-1 text-sm font-semibold text-itc-red dark:text-red-400">{errors.email}</p>}
            </div>

            <div className={errors.linkedIn ? 'error-field' : ''}>
              <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                <Linkedin className="w-4 h-4 text-[#0A66C2]" />
                LinkedIn profile *
              </label>
              <input
                type="text"
                name="linkedIn"
                value={formData.linkedIn}
                onChange={handleInputChange}
                className={inputClasses('linkedIn')}
                placeholder="linkedin.com/in/yourprofile"
              />
              {errors.linkedIn && <p className="mt-1 text-sm font-semibold text-itc-red dark:text-red-400">{errors.linkedIn}</p>}
            </div>
          </div>

          {/* Professional Info */}
          <div className="panel">
            <h2 className="panel-title mb-6">
              What you do
            </h2>

            <div className="grid sm:grid-cols-2 gap-4 mb-4">
              <div className={errors.profession ? 'error-field' : ''}>
                <label className="mb-2 block font-semibold">Profession *</label>
                <input
                  type="text"
                  name="profession"
                  value={formData.profession}
                  onChange={handleInputChange}
                  className={inputClasses('profession')}
                  placeholder="Software Engineer, Product Manager, Founder..."
                />
                {errors.profession && <p className="mt-1 text-sm font-semibold text-itc-red dark:text-red-400">{errors.profession}</p>}
              </div>

              <div>
                <label className="mb-2 block font-semibold">Company</label>
                <input
                  type="text"
                  name="company"
                  value={formData.company}
                  onChange={handleInputChange}
                  className={inputClasses('company')}
                  placeholder="Where you work (optional)"
                />
              </div>
            </div>

            <div>
              <label className="mb-2 block font-semibold">Bio</label>
              <textarea
                name="bio"
                value={formData.bio}
                onChange={handleInputChange}
                placeholder="A few lines about yourself — your background, what you're working on, what you're passionate about..."
                rows={4}
                maxLength={500}
                className={`${inputClasses('bio')} resize-none`}
              />
              <p className="text-sm text-slate-600 dark:text-slate-300 text-right mt-1">
                {formData.bio.length}/500
              </p>
            </div>
          </div>

          {/* Community Signals */}
          <div className="panel">
            <h2 className="panel-title mb-2">
              How members find you
            </h2>
            <p className="text-slate-600 dark:text-slate-300 text-sm mb-6">
              Optional, but this is how members find each other — pick what fits and what you're after.
            </p>

            <div className="mb-6">
              <label className="mb-3 block font-semibold">I am a...</label>
              <div className="flex flex-wrap gap-2">
                {ROLE_OPTIONS.map((option) => {
                  const active = formData.roles.includes(option.value);
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => toggleIn('roles')(option.value)}
                      className={`pick ${active ? 'pick-on' : ''}`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="mb-3 block font-semibold">I'm looking for...</label>
              <div className="flex flex-wrap gap-2">
                {LOOKING_FOR_OPTIONS.map((option) => {
                  const active = formData.lookingFor.includes(option.value);
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => toggleIn('lookingFor')(option.value)}
                      className={`pick ${active ? 'pick-on' : ''}`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Terms & privacy consent */}
          <div className={`slab p-5 ${errors.agreedToTerms ? 'border-red-300 dark:border-red-800 error-field' : 'border-slate-900 dark:border-slate-500'}`}>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.agreedToTerms}
                onChange={(e) => {
                  setFormData(prev => ({ ...prev, agreedToTerms: e.target.checked }));
                  if (errors.agreedToTerms) setErrors(prev => ({ ...prev, agreedToTerms: null }));
                }}
                className="mt-0.5 w-5 h-5 flex-shrink-0 rounded border-slate-900 dark:border-slate-500 text-itc-basil dark:text-emerald-400 focus:ring-itc-green/30 accent-itc-green"
              />
              <span className="text-sm text-slate-700 dark:text-slate-300">
                I am 13 or older and agree to the{' '}
                <Link to="/terms" target="_blank" className="text-itc-basil dark:text-emerald-400 font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                  Terms of Service
                </Link>{' '}and{' '}
                <Link to="/privacy" target="_blank" className="text-itc-basil dark:text-emerald-400 font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                  Privacy Policy
                </Link>. *
              </span>
            </label>
            {errors.agreedToTerms && (
              <p className="mt-3 text-sm font-semibold text-itc-red dark:text-red-400 flex items-center gap-1">
                <AlertCircle className="w-4 h-4" /> {errors.agreedToTerms}
              </p>
            )}
          </div>

          {/* Submit */}
          <div className="pt-4">
            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-ink w-full"
            >
              {isSubmitting ? (
                <>
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Submitting...
                </>
              ) : (
                <>
                  Create your profile
                </>
              )}
            </button>

            {submitError && (
              <div className="mt-4 p-4 bg-red-50 dark:bg-red-900/20 border-2 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm flex items-start gap-2">
                <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            <p className="text-center text-sm text-slate-600 dark:text-slate-300 mt-4">
              By submitting, your name, photo, profession, bio, and LinkedIn will be visible on the community page.
            </p>
          </div>
        </form>
      </div>
    </Page>
  );
};

export default CommunityJoin;
