import { useState } from 'react';
import { motion } from 'framer-motion';
import { Sparkles, Target, TrendingUp, Zap, ArrowRight } from 'lucide-react';
import DecisionInsightsModal from './DecisionInsightsModal';

const CareerMatchCard = ({ careerDecision, onViewInsights }) => {
    const [showModal, setShowModal] = useState(false);

    if (!careerDecision) {
        return null;
    }

    const {
        career,
        confidence = 0,
        skill_match_percentage = 0,
        market_readiness = 0,
        industry_demand = 'stable',
    } = careerDecision;

    const getDemandBadge = (demand) => {
        switch (demand) {
            case 'trending':
                return { bg: 'bg-emerald-500', label: 'High Demand' };
            case 'stable':
                return { bg: 'bg-blue-500', label: 'Stable' };
            default:
                return { bg: 'bg-violet-500', label: 'Emerging' };
        }
    };

    const demandBadge = getDemandBadge(industry_demand);

    return (
        <>
            <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
                className="w-full"
            >
                <div className="bg-card rounded-2xl border border-border overflow-hidden">

                    <div className="p-4 sm:p-5 pb-3.5">
                        <div className="flex items-start justify-between gap-4">
                            <div className="flex-1 min-w-0">
                                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 ${demandBadge.bg} rounded-full mb-2`}>
                                    <TrendingUp className="w-3 h-3 text-white" />
                                    <span className="text-[10px] font-bold text-white uppercase tracking-wide">
                                        {demandBadge.label}
                                    </span>
                                </span>

                                <h2 className="text-lg sm:text-xl font-bold text-foreground leading-snug">
                                    {career}
                                </h2>
                            </div>

                            <button
                                onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setShowModal(true);
                                }}
                                className="flex-shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-colors"
                            >
                                <span>Insights</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>

                    <div className="px-4 sm:px-5 pb-4">
                        <div className="grid grid-cols-3 gap-3">
                            <div className="bg-secondary/40 rounded-xl p-3">
                                <div className="flex items-center gap-1.5 mb-1">
                                    <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                                    <span className="text-[11px] font-semibold text-muted-foreground">
                                        AI Match
                                    </span>
                                </div>
                                <div className="flex items-end gap-0.5">
                                    <span className="text-xl font-bold text-foreground font-mono">{confidence}</span>
                                    <span className="text-xs font-medium text-muted-foreground mb-0.5">%</span>
                                </div>
                                <div className="mt-1.5 h-1.5 bg-secondary rounded-full overflow-hidden">
                                    <div style={{ width: `${confidence}%` }} className="h-full bg-blue-600 rounded-full" />
                                </div>
                            </div>

                            <div className="bg-secondary/40 rounded-xl p-3">
                                <div className="flex items-center gap-1.5 mb-1">
                                    <Target className="w-3.5 h-3.5 text-emerald-500" />
                                    <span className="text-[11px] font-semibold text-muted-foreground">
                                        Skill Fit
                                    </span>
                                </div>
                                <div className="flex items-end gap-0.5">
                                    <span className="text-xl font-bold text-foreground font-mono">{skill_match_percentage}</span>
                                    <span className="text-xs font-medium text-muted-foreground mb-0.5">%</span>
                                </div>
                                <div className="mt-1.5 h-1.5 bg-secondary rounded-full overflow-hidden">
                                    <div style={{ width: `${skill_match_percentage}%` }} className="h-full bg-emerald-500 rounded-full" />
                                </div>
                            </div>

                            <div className="bg-secondary/40 rounded-xl p-3">
                                <div className="flex items-center gap-1.5 mb-1">
                                    <Zap className="w-3.5 h-3.5 text-emerald-600" />
                                    <span className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap">
                                        Job Ready
                                    </span>
                                </div>
                                <div className="flex items-end gap-0.5">
                                    <span className="text-xl font-bold text-foreground font-mono">{market_readiness}</span>
                                    <span className="text-xs font-medium text-muted-foreground mb-0.5">%</span>
                                </div>
                                <div className="mt-1.5 h-1.5 bg-secondary rounded-full overflow-hidden">
                                    <div style={{ width: `${market_readiness}%` }} className="h-full bg-emerald-600 rounded-full" />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </motion.div>

            <DecisionInsightsModal
                isOpen={showModal}
                onClose={() => setShowModal(false)}
                careerDecision={careerDecision}
            />
        </>
    );
};

export default CareerMatchCard;
