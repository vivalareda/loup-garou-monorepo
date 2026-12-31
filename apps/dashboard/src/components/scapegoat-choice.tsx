import type { PlayerListItem } from '@repo/types';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

type ScapegoatChoiceProps = {
  targets: PlayerListItem[];
  onChoose: (voterIds: string[]) => void;
};

/** The dying scapegoat picks everyone who may vote tomorrow. */
export function ScapegoatChoice({ targets, onChoose }: ScapegoatChoiceProps) {
  const [picked, setPicked] = useState<string[]>([]);

  const toggle = (id: string) =>
    setPicked((ids) =>
      ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]
    );

  return (
    <div>
      <div className="mb-2 text-xs font-medium text-gray-500">
        Scapegoat - Choose who votes tomorrow
      </div>
      <div className="flex flex-wrap gap-1.5">
        {targets.map(({ socketId, name }) => (
          <Button
            key={socketId}
            onClick={() => toggle(socketId)}
            size="sm"
            variant={picked.includes(socketId) ? 'default' : 'outline'}
          >
            🐐 {name}
          </Button>
        ))}
        <Button
          disabled={picked.length === 0}
          onClick={() => onChoose(picked)}
          size="sm"
        >
          Confirm
        </Button>
      </div>
    </div>
  );
}
