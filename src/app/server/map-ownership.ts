import { mapsForUser } from '@/app/server/account-services';
import { UnsupportedSchemaVersionError } from '@/contexts/account/acl/map';

// Whether the signed-in user has the map, read under RLS. The history store never answers "no
// map", so chat routes check ownership here before any history work or provider call.
export async function ownsMap(userId: string, id: string): Promise<boolean> {
  try {
    return (await mapsForUser(userId).get(id)) !== undefined;
  } catch (error) {
    // A newer-schema map is still the user's map; only its content is unreadable here.
    if (error instanceof UnsupportedSchemaVersionError) return true;
    throw error;
  }
}
