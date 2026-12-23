import React, { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle } from 'lucide-react';
import Logo from '../../components/ui/Logo';
import { useAuth } from '../../context/AuthContext';
import toast from 'react-hot-toast';
import { getSubjectsForStandard } from '../../constants/olympiadSubjects';
import { STANDARD_OTHERS, STUDENT_STANDARDS, isOthersStandard, standardLabel } from '../../constants/standards';

// Std 1-10, then "Others" (stored as 99) for students who are not in Std 1-10
const standards = STUDENT_STANDARDS;

const levelLabel = (std: number) => {
  if (std === STANDARD_OTHERS) return 'Not in Std 1–10';
  if (std <= 4) return 'Primary';
  if (std <= 7) return 'Middle School';
  return 'Secondary School';
};

const subjects = (std: number) => (isOthersStandard(std) ? [] : getSubjectsForStandard(std));

const StandardSelectionPage: React.FC = () => {
  const { user, updateStandard } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!user) navigate('/login');
    if (user && user.role !== 'student') navigate('/');
  }, [user, navigate]);

  const handleSelect = async (std: number) => {
    try {
      await updateStandard(std);
      toast.success(`${standardLabel(std)} selected!`);
      navigate('/student');
    } catch {
      toast.error('Failed to update standard.');
    }
  };

  return (
    <div className="min-h-screen bg-page">
      <main className="max-w-4xl mx-auto px-4 py-6 sm:py-10">
        <div className="flex items-center justify-between gap-3">
          <Logo size="md" />
          {user?.currentStandard && <Link to="/student" className="btn-secondary">Keep {standardLabel(user.currentStandard)}</Link>}
        </div>
        <h1 className="page-title mt-8">Choose your standard</h1>
        <p className="mt-1 text-text-secondary">
          {user?.currentStandard ? `Currently: ${standardLabel(user.currentStandard)}. You can change anytime.` : 'You will see the exams and classes for the standard you choose.'}
        </p>
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {standards.map((std) => {
            const isSelected = user?.currentStandard === std;
            const list = subjects(std);
            return (
              <button key={std} type="button" onClick={() => handleSelect(std)} aria-pressed={isSelected} data-testid={`standard-option-${isOthersStandard(std) ? 'others' : std}`}
                className={`relative min-h-[88px] p-4 rounded-xl border-[1.5px] text-left ${isSelected ? 'border-brand-primary bg-brand-soft' : 'border-border-subtle bg-surface hover:border-brand-primary hover:bg-surface-alt'}`}>
                {isSelected && <CheckCircle className="absolute top-3 right-3 w-5 h-5 text-brand-primary" aria-hidden />}
                <span className="block font-heading text-lg font-semibold text-text-primary">{standardLabel(std)}</span>
                <span className="block text-sm text-text-secondary">{levelLabel(std)}</span>
                {list.length > 0 && <span className="block mt-1 text-sm text-text-secondary">{list.length} Olympiad subjects</span>}
              </button>
            );
          })}
        </div>
      </main>
    </div>
  );
};

export default StandardSelectionPage;
