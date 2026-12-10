import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { 
  User, Mail, KeyRound, Save, Camera, 
  RefreshCw, CheckCircle2, XCircle, Lock, FolderKanban, Globe, PenTool, Eye, EyeOff
} from 'lucide-react';
import toast from 'react-hot-toast';
import { uploadAvatarImage } from '@/lib/avatarUpload';
import { resolveStorageUrl, handleStorageImageError } from '@/lib/r2Storage';
import RoleBadge from '@/components/ui/RoleBadge';
import UserStatusDot from '@/components/ui/UserStatusDot';
import SignatureCanvas from '@/components/profile/SignatureCanvas';
import { getRoleLabel } from '@/lib/roleUtils';
import { validatePasswordPolicy } from '@/lib/passwordPolicy';
import { useTranslation } from '@/i18n';
import LanguageSwitcher from '@/components/common/LanguageSwitcher';

const Profile = () => {
  const { user, profile, refreshProfile, assignedProjectIds, allProjectsAccess } = useAuth();
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  
  // Tab state: 'info' | 'password' | 'signature'
  const [activeTab, setActiveTab] = useState('info');

  useEffect(() => {
    const requestedTab = searchParams.get('tab');
    if (requestedTab === 'password') {
      setActiveTab('password');
    } else if (requestedTab === 'signature') {
      setActiveTab('signature');
    } else {
      setActiveTab('info');
    }
  }, [searchParams]);

  // Form State
  const [formData, setFormData] = useState({
    full_name: '',
    email: '',
    phone: '',
    position: '',
  });

  const [initialData, setInitialData] = useState({
    full_name: '',
    email: '',
    phone: '',
    position: '',
  });

  // Avatar state
  const [avatarPreview, setAvatarPreview] = useState('');
  const [avatarFile, setAvatarFile] = useState(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);

  // Projects list state
  const [projectsList, setProjectsList] = useState([]);

  // Saving states
  const [savingProfile, setSavingProfile] = useState(false);

  // Password Form State
  const [passwordForm, setPasswordForm] = useState({
    newPassword: '',
    confirmPassword: '',
  });
  const [updatingPassword, setUpdatingPassword] = useState(false);

  useEffect(() => {
    if (profile) {
      const data = {
        full_name: profile.full_name || '',
        email: profile.email || user?.email || '',
        phone: profile.phone || '',
        position: profile.position || '',
      };
      setFormData(data);
      setInitialData(data);
      setAvatarPreview(resolveStorageUrl(profile.avatar_url) || '');
    }
    fetchProjects();
  }, [profile, user]);

  const fetchProjects = async () => {
    try {
      const { data } = await supabase.from('projects').select('id, name, project_code').eq('status', 'active');
      setProjectsList(data || []);
    } catch (e) {
      console.warn('[Profile] Failed to fetch active projects:', e);
    }
  };

  // Check if form is dirty (changed)
  const isFormDirty =
    formData.full_name.trim() !== initialData.full_name.trim() ||
    formData.email.trim().toLowerCase() !== initialData.email.trim().toLowerCase() ||
    formData.phone.trim() !== initialData.phone.trim() ||
    formData.position.trim() !== initialData.position.trim() ||
    avatarFile !== null;

  const getInitials = (name) => {
    if (!name) return 'U';
    const parts = name.trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return name.substring(0, 2).toUpperCase();
  };

  // Handle Avatar Image File Selection
  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate type
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      return toast.error(t('profile.toasts.unsupportedImage'));
    }

    // Validate size (3MB)
    if (file.size > 3 * 1024 * 1024) {
      return toast.error(t('profile.toasts.imageTooLarge'));
    }

    setAvatarFile(file);
    const reader = new FileReader();
    reader.onload = () => setAvatarPreview(reader.result);
    reader.readAsDataURL(file);
  };

  // Handle Profile Update Submission
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!user || !user.id || savingProfile || uploadingAvatar) return;

    const trimmedName = formData.full_name.trim();
    if (!trimmedName) {
      return toast.error(t('profile.toasts.nameRequired'));
    }

    try {
      setSavingProfile(true);
      let updatedAvatarUrl = profile?.avatar_url || null;

      // 1. Upload Avatar Image if newly selected
      if (avatarFile) {
        setUploadingAvatar(true);
        const uploadedUrl = await uploadAvatarImage(user.id, avatarFile);
        if (uploadedUrl) {
          updatedAvatarUrl = uploadedUrl;
        }
        setUploadingAvatar(false);
      }

      // 2. Explicitly Whitelisted Self-Update Payload (Security Enforcement)
      const updatePayload = {
        full_name: trimmedName,
        phone: formData.phone.trim(),
        position: formData.position.trim(),
        avatar_url: updatedAvatarUrl,
        updated_at: new Date().toISOString(),
      };

      // 3. Compare edited email with current Supabase Auth email (case-insensitive & trimmed)
      const currentAuthEmail = (user?.email || '').trim().toLowerCase();
      const editedEmail = formData.email.trim().toLowerCase();
      const isEmailChanged = editedEmail !== '' && editedEmail !== currentAuthEmail;
      let emailNotice = null;
      let emailApplied = false;

      if (isEmailChanged) {
        const { data: authData, error: emailAuthErr } = await supabase.auth.updateUser({ email: editedEmail });
        
        if (emailAuthErr) {
          console.warn('[Profile Email Update Warning]:', emailAuthErr);
          
          if (emailAuthErr.status === 429 || emailAuthErr.message?.includes('42 seconds') || emailAuthErr.message?.includes('security purposes')) {
            const secMatch = emailAuthErr.message?.match(/after (\d+) seconds/i);
            const waitSec = secMatch ? secMatch[1] : '42';
            toast.error(t('profile.toasts.waitEmailCooldown', { sec: waitSec }));
          } else {
            toast.error(t('profile.toasts.emailUpdateFailed', { message: emailAuthErr.message }));
          }
        } else {
          // Check if email confirmation flow is pending or updated immediately
          const pendingEmail = authData?.user?.new_email;
          if (pendingEmail) {
            emailNotice = t('profile.toasts.emailConfirmationSent', { email: editedEmail });
          } else {
            // NOTE: the login email lives in auth.users only — public.profiles has no
            // `email` column, so writing it here fails the whole profile update with
            // HTTP 400 / PGRST204. The auth update above is the only write needed.
            emailApplied = true;
          }
        }
      }

      // 4. Update profiles table for auth.uid() = id
      const { error: profileErr } = await supabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', user.id);

      if (profileErr) throw profileErr;

      // 5. Sync AuthContext to refresh Topbar, Sidebar, & Profile state without page reload
      await refreshProfile();

      const newSavedEmail = isEmailChanged && emailApplied ? editedEmail : (formData.email.trim() || user?.email || '');

      setInitialData({
        full_name: trimmedName,
        email: newSavedEmail,
        phone: formData.phone.trim(),
        position: formData.position.trim(),
      });
      setFormData(prev => ({ ...prev, email: newSavedEmail }));
      setAvatarFile(null);

      if (emailNotice) {
        toast.success(emailNotice, { duration: 6000 });
      } else {
        toast.success(t('profile.toasts.profileUpdated'));
      }
    } catch (err) {
      console.error('Save Profile Error:', err);
      toast.error(err.message || t('profile.toasts.profileUpdateFailed'));
    } finally {
      setSavingProfile(false);
    }
  };

  // Password state
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const passwordValidation = validatePasswordPolicy(passwordForm.newPassword);
  const reqMinLen = passwordForm.newPassword.length >= 12;
  const reqUpper = /[A-Z]/.test(passwordForm.newPassword);
  const reqLower = /[a-z]/.test(passwordForm.newPassword);
  const reqDigit = /[0-9]/.test(passwordForm.newPassword);
  const reqSymbol = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(passwordForm.newPassword);
  const reqNoSpace = passwordForm.newPassword.length > 0 && passwordForm.newPassword === passwordForm.newPassword.trim();
  const passwordsMatch = Boolean(passwordForm.confirmPassword) && passwordForm.newPassword === passwordForm.confirmPassword;

  // Handle Password Update Submission
  const handleUpdatePassword = async (e) => {
    e.preventDefault();
    if (!passwordForm.newPassword) {
      return toast.error(t('profile.toasts.passwordRequired'));
    }
    const policyResult = validatePasswordPolicy(passwordForm.newPassword);
    if (!policyResult.isValid) {
      return toast.error(policyResult.message || t('profile.toasts.passwordTooShort'));
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      return toast.error(t('profile.toasts.passwordsDoNotMatch'));
    }

    try {
      setUpdatingPassword(true);
      const { error } = await supabase.auth.updateUser({
        password: passwordForm.newPassword,
      });

      if (error) throw error;

      setPasswordForm({ newPassword: '', confirmPassword: '' });
      toast.success(t('profile.toasts.passwordChanged'));
    } catch (err) {
      console.error('Update Password Error:', err);
      toast.error(err.message || t('profile.toasts.passwordChangeFailed'));
    } finally {
      setUpdatingPassword(false);
    }
  };

  // Resolve assigned project names
  const assignedProjects = allProjectsAccess
    ? t('profile.allProjectsAccess')
    : assignedProjectIds && assignedProjectIds.length > 0
    ? projectsList
        .filter((p) => assignedProjectIds.includes(p.id))
        .map((p) => p.name)
        .join(', ') || t('profile.noAssignedProjects')
    : t('profile.noAssignedProjects');

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
            <User className="w-7 h-7 text-primary" />
            {t('profile.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {t('profile.subtitle')}
          </p>
        </div>
      </div>

      {/* 1. User Identity Header Card */}
      <Card className="rounded-xl bg-card border border-border shadow-xs overflow-hidden">
        <CardContent className="p-4 sm:p-6">
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6">
            {/* Avatar Container with Upload Overlay */}
            <div className="relative group shrink-0">
              {avatarPreview ? (
                <img
                  src={resolveStorageUrl(avatarPreview)}
                  alt={formData.full_name}
                  className="w-24 h-24 rounded-full object-cover shadow-xs border border-border"
                  onError={(e) => handleStorageImageError(e, avatarFile ? avatarPreview : (profile?.avatar_url || avatarPreview), () => setAvatarPreview(''))}
                />
              ) : (
                <div className="w-24 h-24 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center text-primary font-bold text-2xl shadow-xs">
                  {getInitials(formData.full_name)}
                </div>
              )}

              {/* Upload Trigger Button */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title={t('profile.changePhoto')}
                className="absolute bottom-0 right-0 p-2 rounded-full bg-primary text-primary-foreground shadow-xs hover:bg-primary/90 transition-transform active:scale-95 cursor-pointer"
              >
                <Camera className="w-4 h-4" />
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>

            {/* User Meta Info */}
            <div className="flex-1 text-center sm:text-left space-y-2 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-wrap justify-center sm:justify-start">
                <h2 className="text-xl font-bold text-foreground">
                  {formData.full_name || t('profile.defaultUser')}
                </h2>
                {formData.position && (
                  <span className="inline-block text-xs font-medium text-muted-foreground bg-muted px-2.5 py-0.5 rounded-full font-mono">
                    {formData.position}
                  </span>
                )}
              </div>

              <div className="text-xs text-muted-foreground flex items-center justify-center sm:justify-start gap-2">
                <Mail className="w-3.5 h-3.5" />
                <span className="truncate">{user?.email || formData.email}</span>
              </div>

              {/* Read-Only Badges */}
              <div className="flex items-center justify-center sm:justify-start gap-2 pt-1 flex-wrap">
                <RoleBadge 
                  role={profile?.roles?.code || profile?.role || 'STAFF'} 
                  roleName={profile?.roles?.name} 
                  roleObj={profile?.roles} 
                />

                <UserStatusDot status={profile?.status || 'active'} />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Navigation Tabs (Canonical Radix Tabs) */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="w-full sm:w-fit h-auto flex items-center gap-1.5 bg-muted/50 p-1 rounded-xl border border-border overflow-x-auto scrollbar-none">
          <TabsTrigger
            value="info"
            className="shrink-0 min-h-[44px] sm:min-h-[36px] px-3.5 py-2 rounded-lg font-semibold text-xs gap-2 whitespace-nowrap data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs"
          >
            <User className="w-4 h-4" aria-hidden="true" />
            <span>{t('profile.accountDetails')}</span>
          </TabsTrigger>

          <TabsTrigger
            value="password"
            className="shrink-0 min-h-[44px] sm:min-h-[36px] px-3.5 py-2 rounded-lg font-semibold text-xs gap-2 whitespace-nowrap data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs"
          >
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            <span>{t('profile.changePasswordTab')}</span>
          </TabsTrigger>

          <TabsTrigger
            value="signature"
            className="shrink-0 min-h-[44px] sm:min-h-[36px] px-3.5 py-2 rounded-lg font-semibold text-xs gap-2 whitespace-nowrap data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs"
          >
            <PenTool className="w-4 h-4" aria-hidden="true" />
            <span>{t('profile.signatureTab', 'ลายเซ็น')}</span>
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: Personal Info Form */}
        <TabsContent value="info" className="mt-0">
        <form onSubmit={handleSaveProfile}>
          <Card className="rounded-xl bg-card border border-border shadow-xs">
            <CardContent className="p-4 sm:p-6 space-y-6">
              <div className="font-bold text-sm text-foreground flex items-center gap-2 pb-2 border-b border-border">
                <User className="w-4 h-4 text-primary" />
                {t('profile.editPersonalInfo')}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {/* Full Name */}
                <div className="space-y-1.5">
                  <Label htmlFor="full_name" className="text-xs font-semibold text-foreground">
                    {t('profile.fullName')} <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="full_name"
                    type="text"
                    required
                    value={formData.full_name}
                    onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                    placeholder={t('profile.fullNamePlaceholder')}
                    className="h-9 text-base sm:text-sm rounded-lg bg-background border border-input focus-visible:ring-1 focus-visible:ring-primary"
                  />
                </div>

                {/* Email */}
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-xs font-semibold text-foreground">
                    {t('profile.emailAddress')}
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder={t('profile.emailPlaceholder')}
                    className="h-9 text-base sm:text-sm rounded-lg bg-background border border-input focus-visible:ring-1 focus-visible:ring-primary"
                  />
                </div>

                {/* Phone Number */}
                <div className="space-y-1.5">
                  <Label htmlFor="phone" className="text-xs font-semibold text-foreground">
                    {t('profile.phoneNumber')}
                  </Label>
                  <Input
                    id="phone"
                    type="tel"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder={t('profile.phonePlaceholder')}
                    className="h-9 text-base sm:text-sm rounded-lg bg-background border border-input focus-visible:ring-1 focus-visible:ring-primary"
                  />
                </div>

                {/* Position / Job Title */}
                <div className="space-y-1.5">
                  <Label htmlFor="position" className="text-xs font-semibold text-foreground">
                    {t('profile.position')}
                  </Label>
                  <Input
                    id="position"
                    type="text"
                    value={formData.position}
                    onChange={(e) => setFormData({ ...formData, position: e.target.value })}
                    placeholder={t('profile.positionPlaceholder')}
                    className="h-9 text-base sm:text-sm rounded-lg bg-background border border-input focus-visible:ring-1 focus-visible:ring-primary"
                  />
                </div>

                {/* Interface Language Preference */}
                <div className="space-y-1.5 sm:col-span-2 p-3.5 rounded-lg border border-border/60 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-primary" />
                      {t('profile.interfaceLanguage')}
                    </Label>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {t('profile.switchLangDesc')}
                    </p>
                  </div>
                  <div className="shrink-0">
                    <LanguageSwitcher />
                  </div>
                </div>
              </div>

              {/* READ-ONLY System Controlled Fields */}
              <div className="pt-4 border-t border-border space-y-4">
                <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" /> {t('profile.readOnlySection')}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {/* Read-Only Username */}
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-username-readonly" className="text-xs font-semibold text-muted-foreground">
                      {t('profile.username')}
                    </Label>
                    <Input
                      id="profile-username-readonly"
                      type="text"
                      disabled
                      value={user?.email || formData.email}
                      className="h-9 text-base sm:text-sm rounded-lg bg-muted/50 text-muted-foreground cursor-not-allowed border-dashed border border-input"
                    />
                    <p className="text-[11px] text-muted-foreground italic">
                      {t('profile.usernameHint')}
                    </p>
                  </div>

                  {/* Read-Only Role */}
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-role-readonly" className="text-xs font-semibold text-muted-foreground">
                      {t('profile.systemRole')}
                    </Label>
                    <Input
                      id="profile-role-readonly"
                      type="text"
                      disabled
                      value={getRoleLabel(profile?.roles?.code || profile?.role || 'STAFF', profile?.roles?.name)}
                      className="h-9 text-base sm:text-sm rounded-lg bg-muted/50 text-muted-foreground cursor-not-allowed border-dashed border border-input font-bold"
                    />
                    <p className="text-[11px] text-muted-foreground italic">
                      {t('profile.roleHint')}
                    </p>
                  </div>
                </div>

                {/* Read-Only Projects Access */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <FolderKanban className="w-3.5 h-3.5" /> {t('profile.assignedProjects')}
                  </Label>
                  <div className="p-3 rounded-lg bg-muted/30 text-xs text-foreground font-medium border border-border/50">
                    {assignedProjects}
                  </div>
                </div>
              </div>

              {/* Form Action Buttons */}
              <div className="flex justify-end pt-4">
                <Button
                  type="submit"
                  disabled={!isFormDirty || savingProfile || uploadingAvatar}
                  className="w-full sm:w-auto h-11 sm:h-10 sm:h-9 px-5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs shadow-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {savingProfile || uploadingAvatar ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      {t('profile.saving')}
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      {t('profile.saveProfile')}
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
        </TabsContent>

        {/* TAB 2: Change Password Form */}
        <TabsContent value="password" className="mt-0">
        <form onSubmit={handleUpdatePassword}>
          <Card className="rounded-xl bg-card border border-border shadow-xs">
            <CardContent className="p-4 sm:p-6 space-y-6">
              <div className="font-bold text-sm text-foreground flex items-center gap-2 pb-2 border-b border-border">
                <Lock className="w-4 h-4 text-primary" />
                {t('profile.changePasswordTitle')}
              </div>

              <div className="max-w-md space-y-4">
                {/* New Password */}
                <div className="space-y-1.5">
                  <Label htmlFor="newPassword" className="text-xs font-semibold text-foreground">
                    {t('profile.newPassword')} <span className="text-destructive">*</span>
                  </Label>
                  <div className="relative">
                    <Input
                      id="newPassword"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={12}
                      value={passwordForm.newPassword}
                      onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                      placeholder={t('profile.passwordMinHint')}
                      className="h-9 pr-10 text-base sm:text-sm rounded-lg bg-background border border-input focus-visible:ring-1 focus-visible:ring-primary"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? t('common.hidePassword', 'Hide password') : t('common.showPassword', 'Show password')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Live Password Policy Checklist */}
                {passwordForm.newPassword && (
                  <div className="p-3 rounded-lg bg-muted/40 border border-border/60 space-y-2 text-xs">
                    <span className="font-semibold text-foreground block">
                      {t('settings.defaultPassword.checklistTitle', 'Password Policy Checklist (Live Validation):')}
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <span className={`flex items-center gap-1.5 ${reqMinLen ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'}`}>
                        {reqMinLen ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                        {t('settings.defaultPassword.reqMinLen', 'Minimum 12 characters')}
                      </span>
                      <span className={`flex items-center gap-1.5 ${reqUpper ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'}`}>
                        {reqUpper ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                        {t('settings.defaultPassword.reqUpper', 'At least 1 uppercase letter (A-Z)')}
                      </span>
                      <span className={`flex items-center gap-1.5 ${reqLower ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'}`}>
                        {reqLower ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                        {t('settings.defaultPassword.reqLower', 'At least 1 lowercase letter (a-z)')}
                      </span>
                      <span className={`flex items-center gap-1.5 ${reqDigit ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'}`}>
                        {reqDigit ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                        {t('settings.defaultPassword.reqDigit', 'At least 1 number (0-9)')}
                      </span>
                      <span className={`flex items-center gap-1.5 ${reqSymbol ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'}`}>
                        {reqSymbol ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                        {t('settings.defaultPassword.reqSymbol', 'At least 1 special character (!@#$%^&*)')}
                      </span>
                      <span className={`flex items-center gap-1.5 ${reqNoSpace ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'}`}>
                        {reqNoSpace ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                        {t('settings.defaultPassword.reqNoSpace', 'No leading or trailing spaces')}
                      </span>
                    </div>
                  </div>
                )}

                {/* Confirm Password */}
                <div className="space-y-1.5">
                  <Label htmlFor="confirmPassword" className="text-xs font-semibold text-foreground">
                    {t('profile.confirmPassword')} <span className="text-destructive">*</span>
                  </Label>
                  <div className="relative">
                    <Input
                      id="confirmPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={12}
                      value={passwordForm.confirmPassword}
                      onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                      placeholder={t('profile.confirmPasswordPlaceholder')}
                      className="h-9 pr-10 text-base sm:text-sm rounded-lg bg-background border border-input focus-visible:ring-1 focus-visible:ring-primary"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={showConfirmPassword ? t('common.hidePassword', 'Hide password') : t('common.showPassword', 'Show password')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {passwordForm.confirmPassword && !passwordsMatch && (
                    <p className="text-xs text-destructive font-medium">
                      {t('profile.toasts.passwordsDoNotMatch')}
                    </p>
                  )}
                </div>
              </div>

              {/* Password Action Button */}
              <div className="flex justify-end pt-4">
                <Button
                  type="submit"
                  disabled={updatingPassword || !passwordValidation.isValid || !passwordsMatch}
                  className="w-full sm:w-auto h-11 sm:h-10 sm:h-9 px-5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs shadow-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {updatingPassword ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      {t('profile.updatingPassword')}
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      {t('profile.updatePasswordBtn')}
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
        </TabsContent>

        {/* TAB 3: Digital Signature Management */}
        <TabsContent value="signature" className="mt-0">
          <SignatureCanvas />
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default Profile;
