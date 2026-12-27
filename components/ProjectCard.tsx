
import React from 'react';
import { Project, UserRole } from '../types';
import { Clock, MapPin, Trash2, Calendar, Ruler, User as UserIcon, LayoutTemplate } from 'lucide-react';
import { Avatar } from './Avatar';
import { isProjectCompleted, projectLifeLabel } from '../constants';
import { StorageImage } from './StorageImage';

interface ProjectCardProps {
   project: Project;
   onClick: (project: Project) => void;
   onDelete?: (project: Project) => void;
   currentUserRole?: UserRole;
   pendingDeletion?: boolean;
}

export const ProjectCard: React.FC<ProjectCardProps> = ({
   project,
   onClick,
   onDelete,
   currentUserRole = UserRole.CLIENT,
   pendingDeletion = false,
}) => {
   const handleDeleteClick = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (onDelete) onDelete(project);
   };

   const formatDate = (dateStr?: string) => {
      if (!dateStr) return '—';
      return new Date(dateStr).toLocaleDateString('ru-RU', {
         day: 'numeric',
         month: 'long',
         year: 'numeric'
      });
   };

   // Helper to nicely format the address removing pipes
   const getFormattedAddress = (rawAddr: string) => {
      if (!rawAddr) return 'Адрес не указан';

      // Check if it's the new structured format with pipes
      if (rawAddr.includes('|')) {
         const parts = rawAddr.split('|').map(s => s.trim());
         // Structure: City | JK | Street | House | Flat
         const city = parts[0];
         const jk = parts[1];
         const street = parts[2];
         const house = parts[3];

         // Build a clean comma-separated string: "City, JK, Street, House"
         // We omit the Flat number on the card for privacy/brevity
         return [city, jk, street, house ? `д. ${house}` : ''].filter(Boolean).join(', ');
      }

      return rawAddr;
   };

   // Helper to get clean area string (removing pipes and extra info)
   const getCleanArea = (rawArea: string | undefined) => {
      if (!rawArea) return '—';
      // Split by pipe if exists to ignore "Secondary|Rooms" etc
      const parts = rawArea.split('|');
      const areaVal = parts[0].trim();

      if (!areaVal) return '—';

      // Add m² if missing
      if (areaVal.toLowerCase().includes('м') || areaVal.toLowerCase().includes('m')) {
         return areaVal;
      }
      return `${areaVal} м²`;
   };

   const isCompleted = isProjectCompleted(project.status);
   const statusLabel = projectLifeLabel(project.status);
   const statusStyle = isCompleted
      ? 'bg-emerald-600 text-white shadow-md'
      : 'bg-brand-900 text-white shadow-md';

   const showClientInfo = currentUserRole === UserRole.DESIGNER || currentUserRole === UserRole.ADMIN;
   const showDesignerInfo = currentUserRole === UserRole.CLIENT || currentUserRole === UserRole.ADMIN;

   // Resolve Client Info
   const clientName = project.client?.name || 'Клиент';
   const clientEmail = project.client?.email || project.clientEmail || 'Почта не указана';
   const clientAvatar = project.client?.avatarUrl;

   return (
      <div
         onClick={() => onClick(project)}
         className="vz-project-card group bg-white rounded-[20px] border border-brand-100 hover:border-brand-300 transition-colors cursor-pointer flex flex-col overflow-hidden h-full relative animate-fade-in-up"
      >
         {/* Cover Image Section */}
         <div className="vz-card-cover relative h-52 bg-brand-50 overflow-hidden flex-shrink-0">
            {project.coverUrl ? (
               <StorageImage
                  url={project.coverUrl}
                  alt={project.name}
                  className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
               />
            ) : (
               <div className="w-full h-full flex items-center justify-center text-brand-200 relative overflow-hidden">
                  {/* Fallback geometric pattern */}
                  <svg className="absolute inset-0 w-full h-full text-brand-100/40" fill="currentColor" viewBox="0 0 100 100" preserveAspectRatio="none">
                     <path d="M0 100 L100 0 L100 100 Z" />
                  </svg>
                  <LayoutTemplate className="w-12 h-12 opacity-30 z-10" />
               </div>
            )}

            {/* Overlay Gradient for readability - Stronger at bottom for text */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent opacity-90" />

            {/* Status Badge */}
            <div className={`vz-project-status absolute top-4 left-4 px-3 py-1.5 text-[13px] font-medium rounded-full backdrop-blur-sm ${statusStyle}`}>
               {statusLabel}
            </div>

            {/* Delete Button */}
            {onDelete && (
               <button
                  type="button"
                  onClick={handleDeleteClick}
                  className="absolute top-4 right-4 z-20 p-1.5 bg-white/70 backdrop-blur-sm text-brand-400 rounded-full border border-white/40 hover:bg-white/90 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 transition-colors shadow-sm before:absolute before:-inset-2 before:content-['']"
                  title="Удалить проект"
                  aria-label="Удалить проект"
               >
                  <Trash2 size={16} className="shrink-0" />
               </button>
            )}

            {/* Title & Address Overlay */}
            <div className="absolute bottom-0 left-0 right-0 p-5 text-white">
               <h3 className="vz-card-title font-sans text-xl md:text-2xl leading-tight drop-shadow-md line-clamp-2 mb-2">
                  {project.name}
               </h3>
               {pendingDeletion && (
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-widest text-amber-200">Ожидает удаления</p>
               )}
               <div className="flex items-center gap-2 text-white/90 text-sm font-medium">
                  <MapPin size={14} className="flex-shrink-0 text-brand-300" />
                  <span className="truncate opacity-90">{getFormattedAddress(project.address)}</span>
               </div>
            </div>
         </div>

         {/* Details Body */}
         <div className="vz-card-copy p-6 flex flex-col flex-1">
            {/* Stats Grid */}
            <div className="grid grid-cols-2 gap-4 mb-5 border-b border-subtle pb-4">
               <div className="flex flex-col justify-center">
                  <span className="text-[9px] uppercase tracking-widest text-brand-400 mb-1 flex items-center gap-1.5 font-bold">
                     <Calendar size={12} className="text-brand-300" /> Старт
                  </span>
                  <span className="text-sm font-bold text-brand-800 font-sans">
                     {formatDate(project.createdAt)}
                  </span>
               </div>

               {/* Area Section - Restored Label + Clean Value */}
               <div className="flex flex-col border-l border-subtle pl-4 justify-center">
                  <span className="text-[9px] uppercase tracking-widest text-brand-400 mb-1 flex items-center gap-1.5 font-bold">
                     <Ruler size={12} className="text-brand-300" /> Площадь
                  </span>
                  <span className="text-sm font-bold text-brand-800 font-sans">
                     {getCleanArea(project.area)}
                  </span>
               </div>
            </div>

            {/* Participants Section - Pushed to bottom */}
            <div className="mt-auto space-y-4">
               {showDesignerInfo && (
                  <div className="flex items-center gap-3 group/user">
                     <Avatar url={project.designer?.avatarUrl} name={project.designer?.name} ownerId={project.designer?.id || project.designerId} size="md" />
                     <div className="flex flex-col min-w-0">
                        <span className="text-[9px] uppercase tracking-widest text-brand-400 group-hover/user:text-brand-600 transition-colors">Дизайнер</span>
                        <span className="text-sm font-bold text-brand-800 truncate">{project.designer?.name || 'Не назначен'}</span>
                     </div>
                  </div>
               )}

               {showClientInfo && (
                  <div className="flex items-center gap-3 group/user">
                     <Avatar
                        url={clientAvatar}
                        name={clientName}
                        ownerId={project.client?.id || project.clientId}
                        size="md"
                        className={!project.client ? "bg-brand-50 text-brand-400 border-brand-100" : ""}
                     />
                     <div className="flex flex-col min-w-0">
                        <span className="text-xs font-bold text-brand-800 truncate">
                           {clientName}
                        </span>
                        <span className="text-[10px] text-brand-500 truncate font-medium" title={clientEmail}>
                           {clientEmail}
                        </span>
                     </div>
                  </div>
               )}
            </div>
         </div>
      </div>
   );
};
