import type { ImageAttachment } from "./attachments.ts";
import type { SupabaseClient } from "@supabase/supabase-js";

type PhotoClient = SupabaseClient;

function imageBytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function replaceProfilePhoto(
  client: PhotoClient,
  userId: string,
  isAdmin: boolean,
  targetClientId: string | null,
  image: ImageAttachment,
) {
  let profileQuery = client.from("client_profiles").select(
    "id,full_name,profile_photo_path",
  );
  if (isAdmin && targetClientId) {
    profileQuery = profileQuery.eq("id", targetClientId);
  } else if (!isAdmin && !targetClientId) {
    profileQuery = profileQuery.eq("user_id", userId);
  } else throw new Error("Acesso restrito ao perfil autorizado.");
  const { data: profile, error: profileError } = await profileQuery
    .maybeSingle();
  if (profileError || !profile) {
    throw new Error("Perfil de cliente n\u00e3o encontrado.");
  }

  const newPath = `${profile.id}/photo-${crypto.randomUUID()}.jpg`;
  const { error: uploadError } = await client.storage.from(
    "client-profile-photos",
  )
    .upload(
      newPath,
      new Blob([imageBytesToArrayBuffer(image.bytes)], { type: "image/jpeg" }),
      {
        contentType: "image/jpeg",
        cacheControl: "0",
        upsert: false,
      },
    );
  if (uploadError) throw uploadError;

  const { error: pathError, status: pathStatus } = await client.rpc(
    "set_client_profile_photo_path",
    { p_client_id: profile.id, p_photo_path: newPath },
  );
  if (pathError) {
    if (pathStatus !== 0) {
      await client.storage.from("client-profile-photos").remove([newPath]);
    } else {throw new Error(
        "N\u00e3o foi poss\u00edvel confirmar se a foto foi salva. Atualize o perfil antes de tentar novamente.",
      );}
    throw pathError;
  }

  let warning: string | undefined;
  if (profile.profile_photo_path && profile.profile_photo_path !== newPath) {
    const { error: removeError } = await client.storage.from(
      "client-profile-photos",
    ).remove([profile.profile_photo_path]);
    if (removeError) {
      warning =
        "A nova foto est\u00e1 ativa, mas n\u00e3o foi poss\u00edvel apagar o arquivo anterior.";
    }
  }
  return {
    updated: true,
    profile_name: profile.full_name,
    profile_photo_path: newPath,
    ...(warning ? { warning } : {}),
  };
}

export async function createNailRecord(
  client: PhotoClient,
  isAdmin: boolean,
  clientId: string,
  notes: string,
  images: ImageAttachment[],
) {
  if (!isAdmin) throw new Error("Acesso restrito \u00e0 administradora.");
  if (!images.length) {
    throw new Error("Anexe ao menos uma foto do hist\u00f3rico das unhas.");
  }
  const { data: profile, error: profileError } = await client.from(
    "client_profiles",
  ).select("id,full_name").eq("id", clientId).maybeSingle();
  if (profileError || !profile) {
    throw new Error("A cliente n\u00e3o foi encontrada.");
  }
  const { data: record, error: recordError } = await client.from("nail_records")
    .insert({ client_id: profile.id, notes: notes.trim() || null })
    .select("id,client_id,notes,created_at").single();
  if (recordError || !record) {
    throw recordError ??
      new Error("N\u00e3o foi poss\u00edvel criar o registro.");
  }

  const uploadedPaths: string[] = [];
  try {
    const photoRows: Array<{ nail_record_id: string; photo_path: string }> = [];
    for (const image of images) {
      const path = `${profile.id}/${record.id}/${crypto.randomUUID()}.jpg`;
      const { error } = await client.storage.from("nail-records").upload(
        path,
        new Blob([imageBytesToArrayBuffer(image.bytes)], {
          type: "image/jpeg",
        }),
        {
          cacheControl: "3600",
          upsert: false,
          contentType: "image/jpeg",
        },
      );
      if (error) throw error;
      uploadedPaths.push(path);
      photoRows.push({ nail_record_id: record.id, photo_path: path });
    }
    const { error: photoInsertError } = await client.from("nail_record_photos")
      .insert(photoRows);
    if (photoInsertError) throw photoInsertError;
    return {
      created: true,
      record,
      client_name: profile.full_name,
      photos_added: photoRows.length,
    };
  } catch (error) {
    if (uploadedPaths.length) {
      await client.storage.from("nail-records").remove(uploadedPaths);
    }
    await client.from("nail_record_photos").delete().eq(
      "nail_record_id",
      record.id,
    );
    await client.from("nail_records").delete().eq("id", record.id);
    throw error;
  }
}
