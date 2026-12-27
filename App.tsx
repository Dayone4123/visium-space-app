import { ContentSkeleton } from './components/ui/LoadingSkeleton';
import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { User, UserRole } from './types';
import { signOut, subscribeToAuthChanges } from './services/authService';
import { authGateDecision, clearBrowserAuthTokens, shouldShowAuthScreen, supabaseAuthStorageKey } from './services/authStorage';
import { SUPABASE_URL, supabase } from './services/supabase';
import { ensureProfileEmail, fetchLatestConsentVersions, fetchOwnProfile, mapProfileToUser, requestRegistrationTelegramNotify } from './services/dataService';
import { sanitizeSignupRole } from './services/safeRole';
import { AcceptInvitePage } from './components/employees/AcceptInvitePage';
import { ProfileModal } from './components/ProfileModal';
import { AdminMfaGate } from './components/AdminMfaGate';
import { SupportChatModal } from './components/SupportChatModal';
import { DocumentationCenter } from './components/DocumentationCenter';
import { Modal } from './components/Modal';
import { Onboarding } from './components/Onboarding';
import { Auth } from './components/Auth';
import { AppHeader } from './components/AppHeader';
import { CabinetThemeProvider } from './components/CabinetTheme';
import { AvatarViewerProvider } from './components/Avatar';
import { HashRouter, useNavigate, useLocation, Routes, Route } from 'react-router-dom';
import { toast, Toaster } from 'react-hot-toast';
import { GlobalErrorBoundary } from './components/GlobalErrorBoundary';
import { MaxNudge, shouldOfferMaxNudge } from './components/MaxNudge';
import { DeepLinkResolver } from './components/DeepLinkResolver';

// Import Legal Pages
import { TermsPage } from './components/legal/TermsPage';
import { PrivacyPage } from './components/legal/PrivacyPage';
import { ReconsentModal } from './components/legal/ReconsentModal';
import { PersonalDataConsentPage, DataTransferConsentPage, MarketingConsentPage } from './components/legal/ConsentPages';
import { CURRENT_DATA_TRANSFER_VERSION, RECONSENT_COMPATIBLE_PERSONAL_DATA_VERSIONS, RECONSENT_COMPATIBLE_TERMS_VERSIONS } from './services/legalConfig';
import { StrictCookieConsent } from './components/StrictCookieConsent';
import { RouteRobotsMeta } from './components/seo/RouteRobotsMeta';
import { BriefAestheticsPreview } from './components/brief/BriefAestheticsPreview';
import { ProjectDeletionPreview } from './components/admin/ProjectDeletionPreview';

const AdminDashboard = lazy(() =>
  import('./components/dashboards/AdminDashboard').then((m) => ({ default: m.AdminDashboard })),
);
const DesignerDashboard = lazy(() =>
  import('./components/dashboards/DesignerDashboard').then((m) => ({ default: m.DesignerDashboard })),
);
const ClientDashboard = lazy(() =>
  import('./components/dashboards/ClientDashboard').then((m) => ({ default: m.ClientDashboard })),
);

const describeProfileLoadFailure = (err: unknown): string => {
  if (err instanceof TypeError) return 'network';
  if (!err || typeof err !== 'object') return 'network';
  const failure = err as { code?: string; status?: number; statusCode?: number; message?: string; name?: string };
  const status = Number(failure.status || failure.statusCode);
  const code = failure.code ? String(failure.code) : '';
  const message = failure.message ? String(failure.message) : '';
  if (status === 401 || code === '401' || /unauthori[sz]ed/i.test(message)) return 'unauthorized';
  if (status) return String(status);
  if (code) return code;
  if (/failed to fetch|networkerror|load failed/i.test(message) || failure.name === 'TypeError') return 'network';
  if (message) return message.slice(0, 80);
  return 'network';
};

const AppContent: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const inProject = location.pathname.startsWith('/project/');
  const [isGlobalLoading, setIsGlobalLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [adminMfaReady, setAdminMfaReady] = useState(false);
  const handleAdminMfaVerified = useCallback(() => setAdminMfaReady(true), []);

  const [isSupportChatOpen, setIsSupportChatOpen] = useState(false);
  const [isDocsOpen, setIsDocsOpen] = useState(false);
  const [docsArticleId, setDocsArticleId] = useState<number | null>(null);
  const [clientProjectCount, setClientProjectCount] = useState<number | null>(null);
  const [needsLegalReconsent, setNeedsLegalReconsent] = useState(false);
  const [consentCheckFailed, setConsentCheckFailed] = useState(false);
  const [profileFailure, setProfileFailure] = useState<string | null>(null);
  const [showMaxNudge, setShowMaxNudge] = useState(false);

  const authRequestGeneration = useRef(0);
  const lastProcessedUserId = useRef<string | null>(null);
  const profileReadyForUserId = useRef<string | null>(null);
  const registrationNotifyRequested = useRef<string | null>(null);
  const maxNudgeHandledForSession = useRef<string | null>(null);

  useEffect(() => {
    const subscription = subscribeToAuthChanges(async (event, session) => {
      
      // ВОТ ЭТОТ БЛОК МЕНЯЕМ ПОЛНОСТЬЮ
      if (event === 'TOKEN_REFRESH_ERROR' || event === 'SIGNED_OUT') {
        authRequestGeneration.current++;
        console.warn('Session expired or invalid. Forcing full cleanup...');
        clearBrowserAuthTokens(supabaseAuthStorageKey(SUPABASE_URL));

        lastProcessedUserId.current = null;
        profileReadyForUserId.current = null;
        setCurrentUser(null);
        setNeedsLegalReconsent(false);
        setIsGlobalLoading(false);
        setClientProjectCount(null);
        setShowMaxNudge(false);
        maxNudgeHandledForSession.current = null;
        return;
      }

      const newUserId = session?.user?.id || null;
      const decision = authGateDecision({
        event,
        userId: newUserId,
        lastProcessedUserId: lastProcessedUserId.current,
        profileReadyUserId: profileReadyForUserId.current,
      });
      if (decision === 'wait-for-profile') return;
      if (decision === 'ready') {
        setIsGlobalLoading(false);
        return;
      }
      const requestGeneration = ++authRequestGeneration.current;
      lastProcessedUserId.current = newUserId;
      profileReadyForUserId.current = null;
      setIsGlobalLoading(true);
      setCurrentUser(null);
      setProfileFailure(null);
      setConsentCheckFailed(false);
      setNeedsLegalReconsent(false);
      setClientProjectCount(null);
      setAdminMfaReady(false);
      setShowOnboarding(false);
      setProfileModalOpen(false);
      setIsSupportChatOpen(false);
      setIsDocsOpen(false);

      try {
        if (session?.user) {
          const { data: existingProfile, error: profileError } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', session.user.id)
            .maybeSingle();

          if (requestGeneration !== authRequestGeneration.current) return;
          if (profileError) throw profileError;

          let finalUser: User | null = null;

          if (existingProfile) {
            finalUser = mapProfileToUser({
              ...existingProfile,
              email: existingProfile.email || session.user.email,
              name: existingProfile.name || session.user.email,
            });
          } else {
            const meta = session.user.user_metadata || {};
            const { data: newProfileData, error: createError } = await supabase.from('profiles').insert([
              {
                id: session.user.id,
                email: session.user.email,
                role: sanitizeSignupRole(meta.role),
                name: meta.name || meta.full_name || session.user.email,
                consent_privacy: meta.consent_privacy === true,
                consent_terms: meta.consent_terms === true,
                consent_data_transfer: meta.consent_data_transfer === true,
                consent_marketing: meta.consent_marketing === true,
                consent_at: meta.agreed_at || new Date().toISOString(),
              }
            ]).select().single();

            if (requestGeneration !== authRequestGeneration.current) return;
            if (createError) throw createError;

            if (newProfileData) {
              finalUser = mapProfileToUser(newProfileData);
            }
          }

          if (finalUser) {
            if (finalUser.blockedAt) {
              toast.error('Учётная запись заблокирована');
              await handleLogout();
              return;
            }
            void ensureProfileEmail(finalUser.id, session.user.email);
            if (session.user.email && !finalUser.email) {
              finalUser = { ...finalUser, email: session.user.email };
            }
            setProfileFailure(null);
            profileReadyForUserId.current = finalUser.id;
            setCurrentUser(finalUser);
            // Registration may finish here after a failed profile INSERT or a page reload.
            // Retry recent registrations only; never replay the historical user base.
            const profileCreatedAt = Date.parse(existingProfile?.created_at || '');
            const recentRegistration = !existingProfile || (
              Number.isFinite(profileCreatedAt) && profileCreatedAt <= Date.now()
              && Date.now() - profileCreatedAt < 24 * 60 * 60 * 1000
            );
            if (recentRegistration && finalUser.role !== UserRole.ADMIN
              && registrationNotifyRequested.current !== finalUser.id) {
              registrationNotifyRequested.current = finalUser.id;
              requestRegistrationTelegramNotify();
            }
            if (maxNudgeHandledForSession.current !== finalUser.id) {
              maxNudgeHandledForSession.current = finalUser.id;
              setShowMaxNudge(shouldOfferMaxNudge(finalUser));
            }
            try {
              const accepted = await fetchLatestConsentVersions(finalUser.id);
              if (requestGeneration !== authRequestGeneration.current) return;
              setConsentCheckFailed(false);
              setNeedsLegalReconsent(
                !RECONSENT_COMPATIBLE_PERSONAL_DATA_VERSIONS.includes(accepted.personalData || '') || !RECONSENT_COMPATIBLE_TERMS_VERSIONS.includes(accepted.terms || '') || accepted.dataTransfer !== CURRENT_DATA_TRANSFER_VERSION
              );
            } catch (consentErr) {
              if (requestGeneration !== authRequestGeneration.current) return;
              console.warn('Consent version check failed', consentErr);
              setConsentCheckFailed(true);
            }
            if (finalUser.role === UserRole.ADMIN) {
              setShowOnboarding(false);
            } else {
              if (!finalUser.city || !finalUser.phone) setShowOnboarding(true);
              else setShowOnboarding(false);
            }
          }
        } else {
          profileReadyForUserId.current = null;
          setCurrentUser(null);
          setShowOnboarding(false);
          setNeedsLegalReconsent(false);
        }
      } catch (err) {
        if (requestGeneration !== authRequestGeneration.current) return;
        setProfileFailure(`Не удалось загрузить профиль. Код ошибки: ${describeProfileLoadFailure(err)}. Сессия сохранена.`);
        lastProcessedUserId.current = null;
        profileReadyForUserId.current = null;
        console.error("Auth Error:", err);
      } finally {
        if (requestGeneration === authRequestGeneration.current) setIsGlobalLoading(false);
      }
    });

    return () => { authRequestGeneration.current++; subscription.unsubscribe(); };
  }, []);


  const handleLogout = async () => {
    try {
      const { error } = await signOut();
      if (error) {
        toast.error('Не удалось выйти. Сессия сохранена.');
        return;
      }
    } catch (e) {
      console.error('Error during sign out:', e);
      toast.error('Не удалось выйти. Сессия сохранена.');
      return;
    }

    lastProcessedUserId.current = null;
    profileReadyForUserId.current = null;
    setCurrentUser(null);
    setShowOnboarding(false);
    setNeedsLegalReconsent(false);
    setClientProjectCount(null);
    setShowMaxNudge(false);
    maxNudgeHandledForSession.current = null;
    setIsGlobalLoading(false);
    setProfileFailure(null);
    setConsentCheckFailed(false);
    setIsSupportChatOpen(false);
    setIsDocsOpen(false);
    setDocsArticleId(null);
    navigate('/', { replace: true, state: { shellView: 'auth' } });
  };

  const handleOnboardingComplete = (updatedUser: User) => {
    setCurrentUser(updatedUser);
    setShowOnboarding(false);
  };

  const applyProfile = (next: User) => {
    setCurrentUser((prev) => {
      if (!prev) return next;
      return { ...prev, ...next, email: next.email || prev.email };
    });
  };

  const refreshOwnProfile = async (userId: string) => {
    const profile = await fetchOwnProfile(userId);
    if (profile) applyProfile(profile);
    return profile;
  };

  useEffect(() => {
    setAdminMfaReady(false);
  }, [currentUser?.id]);

  useEffect(() => {
    if (!currentUser?.id) return;
    const userId = currentUser.id;

    const channel = supabase
      .channel(`realtime-profile-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'profiles',
          filter: `id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown>;
          if (!row) return;
          applyProfile(mapProfileToUser({ ...row, id: userId } as any));
        }
      )
      .subscribe();

    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshOwnProfile(userId);
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [currentUser?.id]);

  const openKnowledge = (docId?: number) => {
    setDocsArticleId(docId ?? null);
    setIsDocsOpen(true);
  };

  if (isGlobalLoading) return <div className="vz-skeleton-screen h-dvh overflow-hidden p-6"><ContentSkeleton kind="projects" label="Загрузка сервиса" heading/></div>;
  if (profileFailure) return (
    <div className="min-h-screen flex items-center justify-center bg-brand-50 p-6">
      <div role="alert" className="max-w-md text-center space-y-4">
        <p>{profileFailure}</p>
        <p>Страница не перезагружается автоматически. Сообщите этот код ошибки поддержке.</p>
        <button className="px-4 py-2 bg-brand-900 text-white rounded" onClick={() => window.location.reload()}>Повторить загрузку профиля</button>
        <button className="block mx-auto min-h-11 px-4 py-2 border border-brand-300 rounded text-brand-900 hover:bg-brand-100" onClick={() => setIsSupportChatOpen(true)}>Написать в поддержку</button>
        <button className="block mx-auto" onClick={handleLogout}>Выйти</button>
      </div>
      {isSupportChatOpen && (
        <SupportChatModal isOpen onClose={() => setIsSupportChatOpen(false)} currentUser={null} />
      )}
    </div>
  );
  if (shouldShowAuthScreen(true, Boolean(currentUser))) return <Auth />;
  if (consentCheckFailed) return (
    <div className="min-h-screen flex items-center justify-center bg-brand-50 p-6">
      <div className="max-w-sm text-center space-y-4">
        <p className="text-brand-800">Не удалось проверить сохранённые согласия. Повторно принимать документы сейчас не нужно.</p>
        <button className="px-4 py-2 rounded-lg bg-brand-900 text-white" onClick={() => window.location.reload()}>Повторить проверку</button>
        <button className="block mx-auto text-sm text-brand-500" onClick={handleLogout}>Выйти</button>
      </div>
    </div>
  );
  if (showOnboarding) return (
    <Onboarding
      user={currentUser}
      onComplete={handleOnboardingComplete}
      onBack={handleLogout}
    />
  );
  if (currentUser.role === UserRole.ADMIN && !adminMfaReady) return (
    <AdminMfaGate onVerified={handleAdminMfaVerified} onLogout={handleLogout} />
  );

  return (
    <AvatarViewerProvider key={currentUser.id} userId={currentUser.id} isAdmin={currentUser.role === UserRole.ADMIN}>
    <CabinetThemeProvider>
    <div data-app-shell="cabinet" className="h-screen w-screen supports-[height:100dvh]:h-[100dvh] overflow-hidden flex flex-col bg-[#f9f8f7] font-sans text-gray-900">
      {currentUser && (
        <>
          <ProfileModal
            isOpen={profileModalOpen}
            onClose={() => setProfileModalOpen(false)}
            user={currentUser}
            onUpdate={applyProfile}
            onLogout={handleLogout}
          />
          <SupportChatModal
            isOpen={isSupportChatOpen}
            onClose={() => setIsSupportChatOpen(false)}
            currentUser={currentUser}
          />
          <Modal
            isOpen={isDocsOpen}
            onClose={() => {
              setIsDocsOpen(false);
              setDocsArticleId(null);
            }}
            title="База знаний"
            maxWidth="max-w-6xl"
            panelClassName="vz-help-dialog"
            followVisualViewport
          >
            <DocumentationCenter
              key={docsArticleId ?? 'index'}
              initialDocId={docsArticleId}
              currentUserId={currentUser.id}
              onOpenSupport={() => { setIsDocsOpen(false); setIsSupportChatOpen(true); }}
            />
          </Modal>
        </>
      )}

      <AppHeader
        user={currentUser}
        inProject={inProject}
        showProjectsNav={currentUser.role !== UserRole.CLIENT || (clientProjectCount ?? 0) > 1}
        onOpenProfile={() => setProfileModalOpen(true)}
        onOpenSupportChat={() => setIsSupportChatOpen(true)}
        onOpenKnowledge={openKnowledge}
      />

      {showMaxNudge && !needsLegalReconsent && (
        <MaxNudge
          user={currentUser}
          onClose={async (permanently) => {
            setShowMaxNudge(false);
            if (!permanently) return;
            const { error } = await supabase.rpc('dismiss_own_max_nudge');
            if (error) {
              toast.error('Не удалось сохранить настройку');
              return;
            }
            setCurrentUser((user) => user ? { ...user, maxNudgeOptOut: true } : user);
          }}
        />
      )}

      {needsLegalReconsent && (
        <ReconsentModal
          user={currentUser}
          onAccepted={() => setNeedsLegalReconsent(false)}
          onLogout={handleLogout}
        />
      )}

      <div className="flex-1 w-full flex flex-col overflow-hidden relative min-h-0">
        <GlobalErrorBoundary>
          <Suspense
            fallback={
              <div className="flex-1 min-h-0 overflow-hidden p-4 md:p-6"><ContentSkeleton kind={location.pathname.startsWith('/project/')?'project':'projects'} heading label="Загрузка кабинета"/></div>
            }
          >
            {location.pathname.startsWith('/open/') ? (
              <Routes>
                <Route path="/open/:token" element={<DeepLinkResolver />} />
              </Routes>
            ) : (
              <>
                {currentUser.role === UserRole.ADMIN && <AdminDashboard currentUser={currentUser} onLogout={handleLogout} onOpenProfile={()=>setProfileModalOpen(true)} onOpenSupport={()=>setIsSupportChatOpen(true)} onOpenKnowledge={openKnowledge} />}
                {currentUser.role === UserRole.DESIGNER && (
                  <DesignerDashboard
                    currentUser={currentUser}
                    onLogout={handleLogout}
                    onOpenSupport={() => setIsSupportChatOpen(true)}
                    onOpenProfile={() => setProfileModalOpen(true)}
                    onOpenKnowledge={openKnowledge}
                    onUserUpdate={setCurrentUser}
                  />
                )}
                {currentUser.role === UserRole.CLIENT && (
                  <ClientDashboard
                    currentUser={currentUser}
                    onLogout={handleLogout}
                    onProjectCountChange={setClientProjectCount}
                  />
                )}
              </>
            )}          </Suspense>
        </GlobalErrorBoundary>
      </div>
    </div>
    </CabinetThemeProvider>
    </AvatarViewerProvider>
  );
};

const App = () => {
  useEffect(() => {
    const splashScreen = document.getElementById('splash-screen');
    if (splashScreen) {
      setTimeout(() => {
        splashScreen.classList.add('hidden');
        document.body.classList.remove('loading');
        setTimeout(() => splashScreen.remove(), 600);
      }, 500);
    }
  }, []);

  return (
    <HashRouter>
      <Toaster position="bottom-right" toastOptions={{ duration: 4000, style: { fontSize: '14px', borderRadius: '4px' } }} />
      <StrictCookieConsent />
      <RouteRobotsMeta />
      <Routes>
        <Route path="/accept-invite/:token" element={<AcceptInvitePage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/personal-data-consent" element={<PersonalDataConsentPage />} />
        <Route path="/data-transfer-consent" element={<DataTransferConsentPage />} />
        <Route path="/marketing-consent" element={<MarketingConsentPage />} />
        {import.meta.env.DEV && (
          <>
            <Route path="/preview-brief" element={<BriefAestheticsPreview />} />
            <Route path="/preview-deletion" element={<ProjectDeletionPreview />} />
          </>
        )}
        <Route path="*" element={<AppContent />} />
      </Routes>
    </HashRouter>
  );
};

export default App;
