import React, { useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Upload, User, Lightbulb, Heart, Sparkles, AlertCircle, X } from 'lucide-react';
import ImageCropper from './ImageCropper';
import Page, { Notice } from './Page';

const PROFILE_PIC_SIZE = 400; // Required dimensions in pixels
const MAX_FILE_SIZE_MB = 5;
// In production, use Vercel API. In development, use local Express server
const API_URL = import.meta.env.VITE_API_URL || '';

const ROLE_OPTIONS = [
  { value: 'technical', label: 'Technical', emoji: '👨‍💻', description: 'Engineer, Developer, Data Scientist' },
  { value: 'non-technical', label: 'Non-Technical', emoji: '📊', description: 'Business, Marketing, Operations' },
  { value: 'design', label: 'Design', emoji: '🎨', description: 'Product Design, UX/UI, Creative' },
  { value: 'hybrid', label: 'Hybrid', emoji: '🔀', description: 'Mix of technical & business skills' },
];

const STAGE_OPTIONS = [
  { value: 'idea', label: 'Have an idea', emoji: '💡', description: 'Got a concept, looking for co-founders' },
  { value: 'exploring', label: 'Exploring', emoji: '🔍', description: 'Open to joining the right team' },
  { value: 'building', label: 'Already building', emoji: '🚀', description: 'Working on something, need help' },
  { value: 'experienced', label: 'Serial founder', emoji: '🏆', description: 'Done this before, ready again' },
];

const COMMITMENT_OPTIONS = [
  { value: 'fulltime', label: 'Full-time ready', emoji: '⚡' },
  { value: 'parttime', label: 'Part-time to start', emoji: '🌙' },
  { value: 'depends', label: 'Depends on the opportunity', emoji: '🤔' },
];

const PROMPTS = [
  { id: 'superpower', label: 'My superpower is...', placeholder: 'e.g., "Turning complex problems into simple solutions" or "Getting the first 100 users for any product"', icon: Sparkles },
  { id: 'obsession', label: 'The problem I can\'t stop thinking about...', placeholder: 'e.g., "Why is healthcare billing so broken?" or "How to make sustainable living accessible"', icon: Lightbulb },
  { id: 'cofounder_type', label: 'I\'m the type of co-founder who...', placeholder: 'e.g., "Will be your biggest cheerleader and toughest critic" or "Prefers async work with weekly deep-dives"', icon: User },
  { id: 'looking_for', label: 'I work best with someone who...', placeholder: 'e.g., "Challenges my assumptions respectfully" or "Balances my big-picture thinking with execution"', icon: Heart },
  { id: 'dealbreaker', label: 'A dealbreaker for me is...', placeholder: 'e.g., "Someone who isn\'t transparent about challenges" or "Not willing to do customer discovery"', icon: AlertCircle },
];

const INDUSTRIES = [
  'AI/ML', 'FinTech', 'HealthTech', 'EdTech', 'Climate/Sustainability', 
  'Consumer', 'B2B SaaS', 'E-commerce', 'Real Estate', 'Food & Beverage',
  'Entertainment', 'Travel', 'Social Impact', 'Hardware', 'Open to anything'
];

const CoFounderMatching = () => {
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    linkedIn: '',
    role: '',
    stage: '',
    commitment: '',
    industries: [],
    profilePic: null,
    profilePicPreview: null,
    prompts: {
      superpower: '',
      obsession: '',
      cofounder_type: '',
      looking_for: '',
      dealbreaker: '',
    },
    bio: '',
  });
  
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

  const handlePromptChange = (promptId, value) => {
    setFormData(prev => ({
      ...prev,
      prompts: { ...prev.prompts, [promptId]: value }
    }));
  };

  const handleRoleSelect = (role) => {
    setFormData(prev => ({ ...prev, role }));
    if (errors.role) setErrors(prev => ({ ...prev, role: null }));
  };

  const handleStageSelect = (stage) => {
    setFormData(prev => ({ ...prev, stage }));
    if (errors.stage) setErrors(prev => ({ ...prev, stage: null }));
  };

  const handleCommitmentSelect = (commitment) => {
    setFormData(prev => ({ ...prev, commitment }));
  };

  const handleIndustryToggle = (industry) => {
    setFormData(prev => {
      const industries = prev.industries.includes(industry)
        ? prev.industries.filter(i => i !== industry)
        : [...prev.industries, industry];
      return { ...prev, industries };
    });
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      setErrors(prev => ({ ...prev, profilePic: 'Please upload an image file' }));
      return;
    }

    // Validate file size
    if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
      setErrors(prev => ({ ...prev, profilePic: `File size must be under ${MAX_FILE_SIZE_MB}MB` }));
      return;
    }

    // Validate minimum dimensions before opening cropper
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        if (img.width < PROFILE_PIC_SIZE || img.height < PROFILE_PIC_SIZE) {
          setErrors(prev => ({ 
            ...prev, 
            profilePic: `Image must be at least ${PROFILE_PIC_SIZE}x${PROFILE_PIC_SIZE}px (yours is ${img.width}x${img.height}px)` 
          }));
          return;
        }
        // Open cropper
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
      profilePicPreview: croppedImageBase64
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
    if (!formData.role) newErrors.role = 'Please select your role';
    if (!formData.stage) newErrors.stage = 'Please select your current stage';
    if (!formData.profilePic) newErrors.profilePic = 'Profile picture is required';
    
    // Validate at least 3 prompts are filled
    const filledPrompts = Object.values(formData.prompts).filter(p => p.trim().length > 0);
    if (filledPrompts.length < 3) {
      newErrors.prompts = 'Please answer at least 3 prompts';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError(null);
    
    if (!validateForm()) {
      // Scroll to first error
      const firstError = document.querySelector('.error-field');
      firstError?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setIsSubmitting(true);
    
    try {
      // Prepare payload with base64 image
      const payload = {
        firstName: formData.firstName,
        lastName: formData.lastName,
        email: formData.email,
        linkedIn: formData.linkedIn,
        profilePic: formData.profilePicPreview, // Base64 string
        role: formData.role,
        stage: formData.stage,
        commitment: formData.commitment,
        industries: formData.industries,
        prompts: formData.prompts,
        bio: formData.bio,
      };

      const response = await fetch(`${API_URL}/api/cofounder/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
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

  if (submitSuccess) {
    return (
      <Page tone="orange">
        <Notice as="h1" dish="spritz" title="You're in" actions={<Link to="/" className="btn-ink">Back to the homepage</Link>}>
          Thanks for submitting your profile. We'll review it and match you with potential co-founders from the Italian Tech Club community.
        </Notice>
      </Page>
    );
  }

  return (
    <Page
      tone="orange"
      dish="pizza"
      title="Find your co-founder"
      lead="The best startups are built by great teams. Tell us about yourself, and we'll help you find your match in the Italian tech community."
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


      <div className="max-w-3xl">
        {/* Form */}
        <form 
          onSubmit={handleSubmit}
          className="space-y-14"
        >
          {/* Profile Picture Section */}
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

          {/* Basic Info Section */}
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
                  className={`field ${errors.firstName ? 'field-wrong' : ''}`}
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
                  className={`field ${errors.lastName ? 'field-wrong' : ''}`}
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
                className={`field ${errors.email ? 'field-wrong' : ''}`}
                placeholder="mario@example.com"
              />
              {errors.email && <p className="mt-1 text-sm font-semibold text-itc-red dark:text-red-400">{errors.email}</p>}
            </div>

            <div className={errors.linkedIn ? 'error-field' : ''}>
              <label className="mb-2 block font-semibold">LinkedIn profile *</label>
              <input
                type="url"
                name="linkedIn"
                value={formData.linkedIn}
                onChange={handleInputChange}
                className={`field ${errors.linkedIn ? 'field-wrong' : ''}`}
                placeholder="https://linkedin.com/in/yourprofile"
              />
              {errors.linkedIn && <p className="mt-1 text-sm font-semibold text-itc-red dark:text-red-400">{errors.linkedIn}</p>}
            </div>
          </div>

          {/* Role Selection */}
          <div className={`panel ${errors.role ? 'error-field' : ''}`}>
            <h2 className="panel-title mb-2">
              What's your role? *
            </h2>
            <p className="text-slate-600 dark:text-slate-300 text-sm mb-6">Select the role that best describes your skill set</p>
            
            <div className="grid sm:grid-cols-2 gap-3">
              {ROLE_OPTIONS.map(option => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => handleRoleSelect(option.value)}
                  className={`choice ${formData.role === option.value ? 'choice-on' : ''}`}
                >
                                    <span className="block text-lg font-bold">{option.label}</span>
                  <span className="mt-0.5 block">{option.description}</span>
                </button>
              ))}
            </div>
            {errors.role && <p className="mt-3 text-sm font-semibold text-itc-red dark:text-red-400">{errors.role}</p>}
          </div>

          {/* Stage Selection */}
          <div className={`panel ${errors.stage ? 'error-field' : ''}`}>
            <h2 className="panel-title mb-2">
              Where are you at? *
            </h2>
            <p className="text-slate-600 dark:text-slate-300 text-sm mb-6">What's your current entrepreneurial stage?</p>
            
            <div className="grid sm:grid-cols-2 gap-3">
              {STAGE_OPTIONS.map(option => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => handleStageSelect(option.value)}
                  className={`choice ${formData.stage === option.value ? 'choice-on' : ''}`}
                >
                                    <span className="block text-lg font-bold">{option.label}</span>
                  <span className="mt-0.5 block">{option.description}</span>
                </button>
              ))}
            </div>
            {errors.stage && <p className="mt-3 text-sm font-semibold text-itc-red dark:text-red-400">{errors.stage}</p>}
          </div>

          {/* Commitment Level */}
          <div className="panel">
            <h2 className="panel-title mb-2">Your availability</h2>
            <p className="text-slate-600 dark:text-slate-300 text-sm mb-6">How much time can you commit?</p>
            
            <div className="flex flex-wrap gap-3">
              {COMMITMENT_OPTIONS.map(option => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => handleCommitmentSelect(option.value)}
                  className={`pick ${formData.commitment === option.value ? 'pick-on' : ''}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {/* Industries */}
          <div className="panel">
            <h2 className="panel-title mb-2">What excites you</h2>
            <p className="text-slate-600 dark:text-slate-300 text-sm mb-6">Pick every industry you like</p>
            
            <div className="flex flex-wrap gap-2">
              {INDUSTRIES.map(industry => (
                <button
                  key={industry}
                  type="button"
                  onClick={() => handleIndustryToggle(industry)}
                  className={`pick ${formData.industries.includes(industry) ? 'pick-on' : ''}`}
                >
                  {industry}
                </button>
              ))}
            </div>
          </div>

          {/* Hinge-Style Prompts */}
          <div className={`panel ${errors.prompts ? 'error-field' : ''}`}>
            <h2 className="panel-title mb-2">
              Tell us more
            </h2>
            <p className="text-slate-600 dark:text-slate-300 text-sm mb-6">
              Answer at least 3 prompts to help us find your perfect match
            </p>
            
            <div className="space-y-6">
              {PROMPTS.map(prompt => {
                const Icon = prompt.icon;
                return (
                  <div key={prompt.id}>
                    <label className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">
                      <Icon className="w-4 h-4 text-itc-basil dark:text-emerald-400" />
                      {prompt.label}
                    </label>
                    <textarea
                      value={formData.prompts[prompt.id]}
                      onChange={(e) => handlePromptChange(prompt.id, e.target.value)}
                      placeholder={prompt.placeholder}
                      rows={3}
                      maxLength={300}
                      className="field resize-none"
                    />
                    <p className="text-sm text-slate-600 dark:text-slate-300 text-right mt-1">
                      {formData.prompts[prompt.id].length}/300
                    </p>
                  </div>
                );
              })}
            </div>
            {errors.prompts && (
              <p className="mt-3 text-sm font-semibold text-itc-red dark:text-red-400 flex items-center gap-1">
                <AlertCircle className="w-4 h-4" /> {errors.prompts}
              </p>
            )}
          </div>

          {/* Short Bio */}
          <div className="panel">
            <h2 className="panel-title mb-2">Anything else?</h2>
            <p className="text-slate-600 dark:text-slate-300 text-sm mb-6">
              Share anything else you'd like potential co-founders to know
            </p>
            
            <textarea
              name="bio"
              value={formData.bio}
              onChange={handleInputChange}
              placeholder="Your background, achievements, what makes you unique, or anything else..."
              rows={4}
              maxLength={500}
              className="field resize-none"
            />
            <p className="text-sm text-slate-600 dark:text-slate-300 text-right mt-1">
              {formData.bio.length}/500
            </p>
          </div>

          {/* Submit Button */}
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
                  Submit your profile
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
              By submitting, you agree to be contacted by Italian Tech Club NYC for co-founder matching purposes.
            </p>
          </div>
        </form>
      </div>
    </Page>
  );
};

export default CoFounderMatching;
