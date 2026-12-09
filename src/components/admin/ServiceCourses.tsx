import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { staffFetch } from '@/lib/api-client';

export type MenuServiceCourse = { id: string; name: string; is_default: boolean };

export default function ServiceCourses({ courses, onChanged }: {
  courses: MenuServiceCourse[];
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (method: 'POST' | 'PATCH', body: { name: string; id?: string } | { ids: string[] }) => {
    setSaving(true);
    setError('');
    try {
      const response = await staffFetch('/api/admin/menu/service-courses', {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo actualizar el tiempo de servicio');
      if ('name' in body) {
        setName('');
        setEditing(null);
      }
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los tiempos de servicio');
    } finally {
      setSaving(false);
    }
  };

  const move = (index: number, next: number) => {
    const ids = courses.map(({ id }) => id);
    [ids[index], ids[next]] = [ids[next], ids[index]];
    void save('PATCH', { ids });
  };

  return <section style={{ background: 'var(--bg-surface)', padding: 20, borderRadius: 8, marginBottom: 24, border: '1px solid var(--border-color)' }}>
    <h3 style={{ fontSize: '1.05rem', marginBottom: 14 }}>Tiempos de servicio</h3>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (name.trim()) void save(editing ? 'PATCH' : 'POST', { name: name.trim(), ...(editing && { id: editing }) });
    }} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 10, marginBottom: 14 }}>
      <label style={{ display: 'grid', gap: 6, flex: 1, minWidth: '12rem' }}>
        {editing ? 'Editar nombre' : 'Nombre del nuevo tiempo'}
        <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} disabled={saving}
          style={{ background: 'var(--bg-surface-elevated)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: 4, padding: 10 }} />
      </label>
      <button type="submit" className="btn-secondary" disabled={saving}>
        {!editing && <Plus size={16} aria-hidden />} {editing ? 'Guardar nombre' : 'Crear tiempo'}
      </button>
      {editing && <button type="button" className="btn-secondary" disabled={saving} onClick={() => { setEditing(null); setName(''); }}>Cancelar edición</button>}
    </form>
    {error && <p role="alert" style={{ marginBottom: 12 }}>{error}</p>}
    <ol style={{ margin: 0, paddingLeft: 24 }}>
      {courses.map((course, index) => <li key={course.id} style={{ paddingBlock: 4 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <span style={{ marginRight: 'auto' }}>{course.name}</span>
          {!course.is_default && <button type="button" className="btn-secondary" disabled={saving} onClick={() => { setEditing(course.id); setName(course.name); }}>Editar {course.name}</button>}
          <button type="button" className="btn-secondary" aria-label={`Subir ${course.name}`} disabled={saving || index === 0} onClick={() => move(index, index - 1)}><ArrowUp size={16} /></button>
          <button type="button" className="btn-secondary" aria-label={`Bajar ${course.name}`} disabled={saving || index === courses.length - 1} onClick={() => move(index, index + 1)}><ArrowDown size={16} /></button>
        </div>
      </li>)}
    </ol>
  </section>;
}
