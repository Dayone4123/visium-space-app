
import { ContentSkeleton } from '../ui/LoadingSkeleton';
import React, { useState, useEffect } from 'react';
import { User, Project, UserRole } from '../../types';
import { fetchProjects } from '../../services/dataService';
import { ProjectWorkspace } from './ProjectWorkspace';
import { ProjectCard } from '../ProjectCard';
import { FolderOpen, LogOut, RefreshCw } from 'lucide-react';
import { supabase } from '../../services/supabase';
import { useNavigate, useLocation } from 'react-router-dom';

interface ClientDashboardProps {
   currentUser: User;
   onLogout: () => void;
   onProjectCountChange?: (count: number) => void;
}

export const ClientDashboard: React.FC<ClientDashboardProps> = ({ currentUser, onLogout, onProjectCountChange }) => {
   const navigate = useNavigate();
   const location = useLocation();
   const [projectsList, setProjectsList] = useState<Project[]>([]);
   const [loading, setLoading] = useState(true);
   const [loadError, setLoadError] = useState(false);
   const [refreshKey, setRefreshKey] = useState(0);

   // Check URL for active project
   const urlProjectId = location.pathname.startsWith('/project/') ? location.pathname.split('/')[2] : null;

   useEffect(() => {
      let disposed = false;
      let requestId = 0;
      setLoading(true);
      const load = async () => {
         const activeRequest = ++requestId;
         const data = await fetchProjects(
            currentUser.id,
            UserRole.CLIENT,
            currentUser.email,
            currentUser.organizationId,
         ).catch(() => null);
         if (disposed || activeRequest !== requestId) return;
         setLoadError(data === null);
         if (!data) {
            setProjectsList([]);
            setLoading(false);
            return;
         }
         setProjectsList(data);
         onProjectCountChange?.(data.length);
         setLoading(false);
      };
      load();
      const onFocus = () => { void load(); };
      const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
      window.addEventListener('focus', onFocus);
      document.addEventListener('visibilitychange', onVisible);
      const channel = supabase.channel(`client-project-list-${currentUser.id}`)
         .on('postgres_changes', { event: '*', schema: 'public', table: 'projects', filter: `client_id=eq.${currentUser.id}` }, onFocus)
         .subscribe();
      return () => {
         disposed = true;
         window.removeEventListener('focus', onFocus);
         document.removeEventListener('visibilitychange', onVisible);
         void supabase.removeChannel(channel);
      };
   }, [currentUser.id, currentUser.email, currentUser.organizationId, onProjectCountChange, refreshKey]);

   useEffect(() => {
      if (loading || urlProjectId) return;
      if (projectsList.length === 1) {
         navigate(`/project/${projectsList[0].id}`, { replace: true });
      }
   }, [loading, urlProjectId, projectsList, navigate]);

   if (urlProjectId) {
      return (
         <ProjectWorkspace
            projectId={urlProjectId}
            currentUser={currentUser}
            onBack={() => navigate('/')}
            onLogout={onLogout}
         />
      );
   }

   if (loading || projectsList.length === 1) {
      return (
         <div className="vz-skeleton-screen h-full w-full overflow-hidden p-6"><ContentSkeleton kind={loading?'projects':'project'} label="Загрузка проектов" heading/></div>
      );
   }

   return (
      // FULL WIDTH: w-full added to ensure no cutting off
      <div className="vz-dashboard h-full w-full overflow-y-auto bg-brand-50">
         <div className="p-6 w-full pb-24 animate-fade-in-up">
            <div className="mb-8 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
               <div>
                  <h2 className="vz-dashboard-title mb-1">Мои проекты</h2>
                  <p className="vz-dashboard-caption text-sm">Ваше пространство для вдохновения</p>
               </div>

               {/* Logout Button */}
               <button
                  onClick={onLogout}
                  className="vz-secondary-action bg-white border border-subtle px-4 py-2.5 flex items-center gap-2"
                  title="Выйти из аккаунта"
               >
                  <LogOut size={16} /> Выйти
               </button>
            </div>

            {loadError ? (
            <div role="alert" className="p-6 text-center text-sm text-brand-700">
               Не удалось загрузить проекты. <button type="button" className="p-2 font-semibold underline" onClick={() => setRefreshKey(key => key + 1)}>Повторить</button>
            </div>
            ) : projectsList.length === 0 && !loading ? (
               <div className="text-center py-24 text-slate-400 bg-white/50 border border-subtle rounded-xl backdrop-blur-sm">
                  <FolderOpen size={64} className="mx-auto mb-4 opacity-20 text-slate-300" />
                  <p className="text-sm font-bold uppercase tracking-widest">У вас пока нет активных проектов</p>
                  <p className="text-xs mt-2 text-slate-400">Если дизайнер добавил вас, проект появится здесь.</p>
                  <button type="button" onClick={() => setRefreshKey(key => key + 1)} className="mt-4 inline-flex items-center gap-2 min-h-[44px] px-4 text-sm text-brand-700 border border-brand-200 rounded-md hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-brand-300"><RefreshCw size={16} />Обновить список</button>
               </div>
            ) : (
               /* UPDATED GRID: Max 4 columns for large screens to increase cell size */
               <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-4 gap-6 w-full">
                  {projectsList.map(project => (
                     <ProjectCard
                        key={project.id}
                        project={project}
                        currentUserRole={UserRole.CLIENT}
                        onClick={() => navigate(`/project/${project.id}`)}
                     />
                  ))}
               </div>
            )}
         </div>
      </div>
   );
};
