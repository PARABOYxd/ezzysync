import React, { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { getUsers } from '../../services/userService';
import { useAuth } from '../../hooks/useAuth.jsx';
import Select from '../ui/Select.jsx';

export const UNASSIGNED_MEMBER_VALUE = '__unassigned__';

/**
 * Reusable team member dropdown — only renders for ADMIN users.
 * Props:
 *   value           : string  — currently selected member name ('' = All)
 *   onChange        : fn(name: string) — called with '' for "All"
 *   allowUnassigned : boolean — include "Unassigned" option (value: '__unassigned__')
 *   allLabel        : string  — label for the empty/all option
 *   className       : optional extra wrapper classes
 *   inputClassName  : optional extra select control classes
 */
export default function TeamMemberSelect({
  value,
  onChange,
  allowUnassigned = false,
  allLabel = 'All Members',
  className = '',
  inputClassName = 'h-8 min-h-[32px] text-xs py-0 bg-white dark:bg-zinc-800',
}) {
  const { user } = useAuth();
  const [members, setMembers] = useState([]);

  // Only admins see this
  const isAdmin = user?.role !== 'TEAM_MEMBER';

  useEffect(() => {
    if (!isAdmin) return;
    getUsers()
      .then((users) => setMembers(users.filter((u) => u.name)))
      .catch(() => {});
  }, [isAdmin]);

  if (!isAdmin || (!allowUnassigned && members.length === 0)) return null;

  const options = [
    { value: '', label: allLabel },
    ...(allowUnassigned ? [{ value: UNASSIGNED_MEMBER_VALUE, label: 'Unassigned' }] : []),
    ...members.map((m) => ({
      value: m.name,
      label: m.name,
      hint: m.email || m.role || '',
    })),
  ];

  return (
    <div className={`relative ${className}`}>
      <Select
        icon={Users}
        value={value || ''}
        onChange={(e, val) => onChange(val !== undefined ? val : e?.target?.value || '')}
        options={options}
        className="w-full"
        inputClassName={inputClassName}
      />
    </div>
  );
}
