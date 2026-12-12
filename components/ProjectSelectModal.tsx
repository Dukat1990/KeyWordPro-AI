import React, { useState } from 'react';
import { 
  FolderOpen, Plus, Trash2, Search, X, Check, Calendar, Hash, MinusSquare, Layers, Sparkles, FolderPlus
} from 'lucide-react';
import { Project } from '../types';

interface ProjectSelectModalProps {
  isOpen: boolean;
  projects: Project[];
  currentProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  onCreateProject: (name: string, theme: string) => void;
  onDeleteProject: (projectId: string, projectName: string) => void;
  onClose: () => void;
  allowClose?: boolean;
}

export const ProjectSelectModal: React.FC<ProjectSelectModalProps> = ({
  isOpen,
  projects,
  currentProjectId,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onClose,
  allowClose = true,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectTheme, setNewProjectTheme] = useState('');

  if (!isOpen) return null;

  const filteredProjects = projects.filter(p => 
    p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (p.theme && p.theme.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newProjectName.trim();
    if (!name) return;
    onCreateProject(name, newProjectTheme.trim());
    setNewProjectName('');
    setNewProjectTheme('');
    setIsCreating(false);
  };

  return (
    <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-md z-[200] flex items-center justify-center p-4">
      <div className="bg-white rounded-[2.5rem] w-full max-w-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 border border-slate-100 flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="p-6 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-600 rounded-2xl shadow-lg shadow-blue-500/20">
              <FolderOpen size={20} className="text-white" />
            </div>
            <div>
              <h2 className="text-base font-black uppercase tracking-tight">
                {isCreating ? 'Создание нового проекта' : 'Выбор проекта'}
              </h2>
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                Всего проектов: <span className="text-blue-400 font-black">{projects.length}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!isCreating && (
              <button
                type="button"
                onClick={() => setIsCreating(true)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 shadow-lg shadow-blue-900/30 cursor-pointer"
              >
                <Plus size={14} /> Новый проект
              </button>
            )}
            {allowClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 hover:bg-slate-800 text-slate-400 hover:text-white rounded-full transition-colors cursor-pointer"
              >
                <X size={20} />
              </button>
            )}
          </div>
        </div>

        {/* Modal Content */}
        {isCreating ? (
          <form onSubmit={handleCreate} className="p-8 space-y-5 flex-1 overflow-y-auto">
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                Название проекта <span className="text-red-500">*</span>
              </label>
              <input
                autoFocus
                type="text"
                required
                placeholder="Например: Пластиковые окна Москва"
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                Тематика / Направление (необязательно)
              </label>
              <input
                type="text"
                placeholder="Например: Установка окон, остекление балконов"
                value={newProjectTheme}
                onChange={(e) => setNewProjectTheme(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
            </div>

            <div className="p-4 bg-blue-50/50 border border-blue-100 rounded-2xl">
              <p className="text-[11px] text-blue-900 font-medium leading-relaxed">
                После создания проекта вы сможете загрузить список ключевых фраз через буфер обмена или файл, сгруппировать их по папкам и отфильтровать минус-слова.
              </p>
            </div>

            <div className="flex gap-3 pt-3">
              <button
                type="submit"
                disabled={!newProjectName.trim()}
                className="flex-1 py-3.5 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-200 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-xl shadow-blue-500/20 transition-all cursor-pointer"
              >
                Создать и открыть
              </button>
              {projects.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="px-6 py-3.5 bg-slate-100 text-slate-600 rounded-2xl text-xs font-black uppercase tracking-widest hover:bg-slate-200 transition-all cursor-pointer"
                >
                  Назад к списку
                </button>
              )}
            </div>
          </form>
        ) : (
          <div className="flex-1 flex flex-col overflow-hidden bg-slate-50/50">
            {/* Search Bar */}
            {projects.length > 0 && (
              <div className="p-4 bg-white border-b border-slate-100 flex items-center gap-3 shrink-0">
                <div className="relative flex-1 flex items-center">
                  <Search size={15} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Поиск по названию или тематике проекта..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 text-slate-400 hover:text-slate-600"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 shrink-0">
                  Всего: {projects.length}
                </span>
              </div>
            )}

            {/* Projects List */}
            <div className="flex-1 overflow-y-auto p-5 space-y-3 custom-scrollbar">
              {projects.length === 0 ? (
                <div className="py-16 text-center flex flex-col items-center justify-center space-y-4">
                  <div className="p-4 bg-blue-50 text-blue-600 rounded-3xl">
                    <FolderPlus size={36} />
                  </div>
                  <div>
                    <p className="text-sm font-black uppercase tracking-wider text-slate-800">
                      У вас пока нет проектов
                    </p>
                    <p className="text-xs text-slate-400 font-medium max-w-sm mt-1">
                      Создайте свой первый семантический проект для сбора и кластеризации ключевых слов.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCreating(true)}
                    className="px-6 py-3 bg-blue-600 text-white rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg shadow-blue-500/25 hover:bg-blue-500 transition-all cursor-pointer"
                  >
                    + Создать первый проект
                  </button>
                </div>
              ) : filteredProjects.length === 0 ? (
                <div className="py-12 text-center text-slate-400 font-medium text-xs">
                  Проекты по запросу «{searchQuery}» не найдены
                </div>
              ) : (
                filteredProjects.map(p => {
                  const isCurrent = p.id === currentProjectId;
                  const totalKeywords = p.keywords ? p.keywords.filter(k => !k.isNegative).length : 0;
                  const negativeKeywords = p.keywords ? p.keywords.filter(k => k.isNegative).length : 0;
                  const groupsCount = p.groups ? p.groups.length : 0;

                  return (
                    <div
                      key={p.id}
                      onClick={() => onSelectProject(p.id)}
                      className={`p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-4 group ${
                        isCurrent 
                          ? 'bg-blue-50/70 border-blue-300 shadow-md ring-1 ring-blue-400' 
                          : 'bg-white border-slate-200/80 hover:border-blue-300 hover:shadow-sm'
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`text-sm font-black truncate ${isCurrent ? 'text-blue-700' : 'text-slate-800 group-hover:text-blue-600'}`}>
                            {p.name}
                          </span>
                          {isCurrent && (
                            <span className="bg-blue-600 text-white text-[8px] font-black uppercase px-2 py-0.5 rounded-full">
                              Текущий
                            </span>
                          )}
                        </div>

                        {p.theme && (
                          <p className="text-[11px] text-slate-500 truncate mt-0.5 font-medium">
                            {p.theme}
                          </p>
                        )}

                        <div className="flex items-center gap-3 mt-2 text-[10px] font-bold text-slate-400 flex-wrap">
                          <span className="flex items-center gap-1 bg-slate-100 px-2 py-0.5 rounded-md text-slate-700">
                            <Hash size={11} className="text-slate-400" /> {totalKeywords.toLocaleString()} фраз
                          </span>
                          <span className="flex items-center gap-1 bg-red-50 px-2 py-0.5 rounded-md text-red-700">
                            <MinusSquare size={11} className="text-red-400" /> {negativeKeywords.toLocaleString()} минус-слов
                          </span>
                          <span className="flex items-center gap-1 bg-slate-100 px-2 py-0.5 rounded-md text-slate-600">
                            <Layers size={11} className="text-slate-400" /> {groupsCount} групп
                          </span>
                          {p.createdAt && (
                            <span className="flex items-center gap-1 text-slate-400 ml-auto">
                              <Calendar size={11} /> {new Date(p.createdAt).toLocaleDateString('ru-RU')}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteProject(p.id, p.name);
                          }}
                          className="p-2 rounded-xl text-slate-300 hover:text-red-600 hover:bg-red-50 transition-colors"
                          title="Удалить проект"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
