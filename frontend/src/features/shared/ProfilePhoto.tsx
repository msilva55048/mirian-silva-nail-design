import {useEffect, useState} from "react";
import {createPortal} from "react-dom";
import {supabase} from "../../lib/supabase";
import "./ProfilePhoto.css";

type Props = {profileId: string; name: string; path?: string | null; editable?: boolean; viewable?: boolean; onSaved?: (path: string | null) => void; size?: number};

function errorMessage(error: unknown): string {
    const detail = error as {message?: string; status?: number; statusCode?: string | number; code?: string};
    const message = detail?.message ?? "";
    const status = Number(detail?.status ?? detail?.statusCode);
    if (status === 401 || /jwt expired|invalid jwt|token is expired/i.test(message)) return "Sua sessão expirou. Entre novamente e tente salvar a foto.";
    if (status === 403 || detail?.code === "42501" || /row-level security|permission denied|accessdenied/i.test(message)) return "Você não tem permissão para alterar esta foto. Confira sua conta e tente novamente.";
    return message || "Não foi possível atualizar a foto. Tente novamente.";
}

async function prepareImage(file: File, cropX: number, cropY: number): Promise<Blob> {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Escolha uma imagem JPG, PNG ou WebP.");
    if (file.size > 10 * 1024 * 1024) throw new Error("A imagem deve ter até 10 MB.");
    let source: CanvasImageSource;
    let width: number;
    let height: number;
    let release: () => void;
    if (typeof createImageBitmap === "function") {
        const bitmap = await createImageBitmap(file);
        source = bitmap; width = bitmap.width; height = bitmap.height; release = () => bitmap.close();
    } else {
        const objectUrl = URL.createObjectURL(file);
        const image = new Image();
        image.src = objectUrl;
        try { await image.decode(); } catch { URL.revokeObjectURL(objectUrl); throw new Error("Não foi possível abrir esta imagem."); }
        source = image; width = image.naturalWidth; height = image.naturalHeight; release = () => URL.revokeObjectURL(objectUrl);
    }
    const cropSize = Math.min(width, height);
    const sx = (width - cropSize) * cropX / 100;
    const sy = (height - cropSize) * cropY / 100;
    const outputSize = Math.min(1200, cropSize);
    const canvas = document.createElement("canvas");
    canvas.width = outputSize;
    canvas.height = outputSize;
    const context = canvas.getContext("2d");
    if (!context) {release(); throw new Error("Não foi possível preparar esta imagem.");}
    context.drawImage(source, sx, sy, cropSize, cropSize, 0, 0, outputSize, outputSize);
    release();
    return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Não foi possível preparar esta imagem.")), "image/jpeg", 0.84));
}

export default function ProfilePhoto({profileId, name, path, editable = false, viewable = false, onSaved, size = 56}: Props) {
    const [photo, setPhoto] = useState<{path: string; url: string} | null>(null);
    const [preview, setPreview] = useState("");
    const [pendingFile, setPendingFile] = useState<File | null>(null);
    const [cropX, setCropX] = useState(50);
    const [cropY, setCropY] = useState(50);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const [showViewer, setShowViewer] = useState(false);
    useEffect(() => () => {if (preview) URL.revokeObjectURL(preview);}, [preview]);
    useEffect(() => {
        let alive = true;
        if (path) void supabase.storage.from("client-profile-photos").createSignedUrl(path, 3600).then(({data, error}) => {
            if (!alive) return;
            if (data?.signedUrl) setPhoto({path, url: data.signedUrl});
            if (error) setMessage(errorMessage(error));
        }).catch((error: unknown) => {if (alive) setMessage(errorMessage(error));});
        return () => {alive = false;};
    }, [path]);
    useEffect(() => {
        if (!showViewer) return;
        const previousOverflow = document.body.style.overflow;
        const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setShowViewer(false); };
        document.body.style.overflow = "hidden";
        window.addEventListener("keydown", closeOnEscape);
        return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("keydown", closeOnEscape); };
    }, [showViewer]);
    async function save(file?: File) {
        if (!file && !path) return;
        setBusy(true); setMessage("");
        try {
            if (file) {
                const {data: {session}, error: sessionError} = await supabase.auth.getSession();
                if (sessionError) throw sessionError;
                if (!session) throw new Error("Sua sessão expirou. Entre novamente e tente salvar a foto.");
                const blob = await prepareImage(file, cropX, cropY);
                const uploadedPath = `${profileId}/profile.jpg`;
                const {error} = await supabase.storage.from("client-profile-photos").upload(uploadedPath, blob, {upsert: true, contentType: "image/jpeg", cacheControl: "0"});
                if (error) throw error;
                const {error: pathError} = await supabase.rpc("set_client_profile_photo_path", {p_client_id: profileId, p_photo_path: uploadedPath});
                if (pathError) throw pathError;
                onSaved?.(uploadedPath);
                setPreview(""); setPendingFile(null);
                const {data: signed, error: signedError} = await supabase.storage.from("client-profile-photos").createSignedUrl(uploadedPath, 3600);
                if (signedError || !signed?.signedUrl) {
                    setMessage("A foto foi salva, mas não foi possível carregá-la agora. Reabra o perfil para atualizar.");
                    return;
                }
                setPhoto({path: uploadedPath, url: signed.signedUrl});
            } else {
                const {data: {session}, error: sessionError} = await supabase.auth.getSession();
                if (sessionError) throw sessionError;
                if (!session) throw new Error("Sua sessão expirou. Entre novamente e tente remover a foto.");
                const {error} = await supabase.storage.from("client-profile-photos").remove([`${profileId}/profile.jpg`]);
                if (error) throw error;
                const {error: pathError} = await supabase.rpc("set_client_profile_photo_path", {p_client_id: profileId, p_photo_path: null});
                if (pathError) throw pathError;
                setPhoto(null);
                onSaved?.(null);
            }
            setPreview(""); setPendingFile(null); setMessage("Foto atualizada.");
        } catch (error) { setMessage(errorMessage(error)); }
        finally { setBusy(false); }
    }
    const photoUrl = preview || (path && photo?.path === path ? photo.url : "");
    return <section className="profile-photo" style={{"--profile-photo-size": `${size}px`} as React.CSSProperties}>
        {photoUrl ? <img src={photoUrl} alt={`Foto de ${name}`} style={{...(preview ? {objectPosition: `${cropX}% ${cropY}%`} : {}), ...(viewable ? {cursor: "zoom-in"} : {})}} onClick={viewable ? (event) => {event.stopPropagation(); setShowViewer(true);} : undefined} onKeyDown={viewable ? (event) => {if (event.key === "Enter" || event.key === " ") {event.preventDefault(); event.stopPropagation(); setShowViewer(true);}} : undefined} role={viewable ? "button" : undefined} tabIndex={viewable ? 0 : undefined} aria-label={viewable ? `Ampliar foto de ${name}` : undefined} /> : <span aria-hidden="true" />}
        {editable && <section className="profile-photo__controls"><label>{pendingFile ? "Escolher outra" : path ? "Alterar foto" : "Adicionar foto"}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => {const file = event.target.files?.[0]; if (!file) return; setMessage(""); setCropX(50); setCropY(50); setPendingFile(file); setPreview(URL.createObjectURL(file)); event.currentTarget.value = "";}} /></label>{pendingFile && <><label className="profile-photo__crop">Horizontal<input aria-label="Ajustar enquadramento horizontal" type="range" min="0" max="100" value={cropX} onChange={(event) => setCropX(Number(event.target.value))} /></label><label className="profile-photo__crop">Vertical<input aria-label="Ajustar enquadramento vertical" type="range" min="0" max="100" value={cropY} onChange={(event) => setCropY(Number(event.target.value))} /></label><button type="button" disabled={busy} onClick={() => void save(pendingFile)}>{busy ? "Enviando…" : "Salvar foto"}</button><button type="button" disabled={busy} onClick={() => {setPendingFile(null); setPreview("");}}>Cancelar</button></>}{path && !pendingFile && <button type="button" disabled={busy} onClick={() => void save()}>{busy ? "Removendo…" : "Remover"}</button>}</section>}
        {message && <small role="status">{message}</small>}
        {showViewer && photoUrl && createPortal(<div className="profile-photo-viewer" role="dialog" aria-modal="true" aria-label={`Foto de ${name}`} onClick={(event) => {if (event.target === event.currentTarget) setShowViewer(false);}}><button type="button" aria-label="Fechar foto" onClick={() => setShowViewer(false)}>×</button><img src={photoUrl} alt={`Foto de ${name}`} /></div>, document.body)}
    </section>;
}
