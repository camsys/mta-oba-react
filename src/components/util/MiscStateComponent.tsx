import React, {createContext, ReactNode, useContext, useState} from "react";
import {CardStateObject, FavoritesCookies, RouteInterface, StopInterface, AgencyAndId, primaryDelimiter} from "../../js/updateState/DataModels";
import Cookies from "js-cookie"
import {
    extractRouteInterface,
    extractStopInterface,
    isRouteInterface,
    isStopInterface
} from "../../js/updateState/DataModelsUtils";
import log from 'loglevel';

const FavoritesCookieStateContext = createContext<{
    favoritesState:FavoritesCookies,
    setFavoritesState: React.Dispatch<React.SetStateAction<FavoritesCookies>>;
}|undefined>(undefined)



const FavoritesCookieStateProvider = ({children} : {children:ReactNode}):JSX.Element =>{
    const [favoritesState,setFavoritesState] = useState<FavoritesCookies>(() => {
        let favorites: FavoritesCookies = {favorites:[],favoritesIds:[]}
        let idsCookie = Cookies.get(favoritesIdsCookieIdentifier)
        // Convert old favorites cookie into new format
        const oldFavoritesCookie = Cookies.get(oldFavoritesCookieIdentifier)
        if (oldFavoritesCookie) {
            try {
                let json = JSON.parse(oldFavoritesCookie)
                log.info("old favorites json", json, json?.favorites, typeof favorites?.favorites)
                if (json?.favorites) {
                    let favoritesIds = idsCookie?.split(",")
                    favoritesIds = favoritesIds ? favoritesIds : []
                    json?.favorites.forEach((fav: StopInterface | RouteInterface) => {
                        log.info("reading favorite", fav)
                        if (isStopInterface(fav) || isRouteInterface(fav)) {
                            let targetId = fav.datumId.id
                            if (!Cookies.get(targetId)) {
                                Cookies.set(targetId,JSON.stringify(fav),{ expires: 365*5 })
                            }
                            if (!favoritesIds?.includes(targetId)) {
                                favoritesIds?.push(targetId)
                            }
                        }
                    })
                    Cookies.set(favoritesIdsCookieIdentifier,favoritesIds.join(","),{ expires: 365*5 })
                }
                Cookies.remove(oldFavoritesCookieIdentifier)
                idsCookie = Cookies.get(favoritesIdsCookieIdentifier)
            } catch (e){
                log.info("Cannot convert old cookies.",oldFavoritesCookie)
            }
        }

        let favoritesObjectCookies: (string | undefined)[] = []
        idsCookie?.split(",")?.forEach((id) => {
            favoritesObjectCookies.push(Cookies.get(id))
        })

        log.info("got favorites",favoritesObjectCookies)

        favoritesObjectCookies?.forEach((cookie) => {
            try {
                let fav = JSON.parse(cookie ?? "")
                log.info("favorites json loaded ", fav, typeof favorites?.favorites)
                if (fav) {
                    log.info("received favorite", fav)
                    if (isStopInterface(fav))
                    {
                        fav.datumId  = fav.id = AgencyAndId.get(fav.datumId.agency + primaryDelimiter +fav.datumId.id)
                    }
                    else if (isRouteInterface(fav)) {
                        fav.datumId  = fav.routeId = AgencyAndId.get(fav.datumId.agency + primaryDelimiter +fav.datumId.id)
                    } else {
                        log.warn("invalid favorite item, must be either stop or route interface", fav)
                        return
                    }
                    favorites.favorites.push(fav)
                    if (idsCookie?.split(",")?.includes(fav.datumId.id)) {
                        favorites.favoritesIds.push(fav.datumId)
                    }
                }
            } catch (e){
                log.info("cookies are broken.",favoritesObjectCookies)
                setFavoritesCookies(favorites)
            }
        })
        return favorites
    })

    return (<FavoritesCookieStateContext.Provider value={{favoritesState,setFavoritesState}}>
        {children}
    </FavoritesCookieStateContext.Provider>)
}

const setFavoritesCookies = (cookies: FavoritesCookies): void => {
    cookies.favorites.forEach((f) => {
        log.info("setting cookie: ",f,JSON.stringify(f))
        Cookies.set(f.datumId.id,JSON.stringify(f),{ expires: 365*5 })
    })
    Cookies.set(favoritesIdsCookieIdentifier, cookies.favoritesIds.map(id => id.id).join(","),{ expires: 365*5 })
}

const isValidFavorite = (datum: unknown): boolean => {
    if(!(isStopInterface(datum) || isRouteInterface(datum))){
        log.warn("invalid favorite item, must be either stop or route interface",datum)
        return false}
    return true
}

const getId = (datum: StopInterface | RouteInterface): AgencyAndId | null => {
    if(!isValidFavorite(datum)){return null}
    return datum.datumId
}

const useFavorite = (): { addFavorite: (datum: StopInterface | RouteInterface) => void; removeFavorite: (datum: StopInterface | RouteInterface) => void; isFavorite: (datum: StopInterface | RouteInterface) => boolean; reorderFavorite: (favoritesId: AgencyAndId, indexChange: number) => void } => {
    const {favoritesState,setFavoritesState} = useContext(FavoritesCookieStateContext)!
    const removeFavorite = (datum:StopInterface | RouteInterface): void =>{
        if(!isValidFavorite(datum)){return}
        let targetId = getId(datum)
        // TODO: IF FAVORITES WORK DELETE THIS LINE
        // let targetId = isRouteInterface(datum)? datum?.routeId : datum?.id
        let newFavorites: FavoritesCookies = {favorites:[], favoritesIds: []}
        newFavorites.favorites = favoritesState.favorites.filter(d=> getId(d) !== targetId)
        newFavorites[favoritesIdsCookieIdentifier] = favoritesState.favoritesIds.filter(id=> id !== targetId)
        setFavoritesCookies(newFavorites)
        Cookies.remove(targetId!.id)
        log.info("previous favorites state",favoritesState)
        setFavoritesState(newFavorites)
        log.info("new favorites state",favoritesState)
    }


    const addFavorite = (datum:StopInterface | RouteInterface): void =>{
        log.info("add favorite requested",datum)
        if(!isValidFavorite(datum)){return}
        log.info("adding favorite",datum)
        const extracted = isRouteInterface(datum)? extractRouteInterface(datum):extractStopInterface(datum)
        if(!extracted) return
        let newFavorites: FavoritesCookies = {favorites: [...favoritesState.favorites], favoritesIds: [...favoritesState.favoritesIds]}
        if(newFavorites.favorites.some(f=>(getId(extracted)?.toString()===getId(f)?.toString()))){return}
        newFavorites.favorites.push(extracted)
        newFavorites.favoritesIds.push(extracted.datumId)
        setFavoritesCookies(newFavorites)
        setFavoritesState(newFavorites)
    }

    const isFavorite = (datum:StopInterface | RouteInterface): boolean =>{
        if(!isValidFavorite(datum)){return false}
        if(favoritesState.favorites.some(f=>(
            log.info("checking if favorite",datum,"matches",f,getId(datum)?.toString(),getId(f)?.toString(),"result:",getId(datum)?.toString()===getId(f)?.toString()),
            getId(datum)?.toString()===getId(f)?.toString()
        ))){
            return true
        }
        return false
    }

    const reorderFavorite = (favoritesId : AgencyAndId, indexChange : number): void => {
        let newFavorites: FavoritesCookies = {favorites: favoritesState.favorites, favoritesIds: favoritesState.favoritesIds}
        let favoriteIndex = newFavorites.favoritesIds.indexOf(favoritesId)
        if ((indexChange < 0 && favoriteIndex > 0) || (indexChange > 0 && favoriteIndex < newFavorites.favoritesIds.length - 1)) {
            newFavorites.favoritesIds.splice(favoriteIndex, 1)
            let deletedFavorite = newFavorites.favorites.splice(favoriteIndex, 1)
            log.info(`removed favorite ${favoritesId} from initial position`)
            newFavorites.favoritesIds.splice(favoriteIndex + indexChange, 0, favoritesId)
            newFavorites.favorites.splice(favoriteIndex + indexChange, 0, deletedFavorite[0])
            log.info(`reinserted favorite ${favoritesId} at position ${favoriteIndex + indexChange} (${indexChange})`)
            setFavoritesCookies(newFavorites)
            setFavoritesState(newFavorites)
            log.info("updated favorites state",favoritesState)
        }
    }

    return {addFavorite,removeFavorite,isFavorite, reorderFavorite}
}



const oldFavoritesCookieIdentifier = "favorites"
const favoritesIdsCookieIdentifier = "favoritesIds"

export {FavoritesCookieStateContext,FavoritesCookieStateProvider,oldFavoritesCookieIdentifier,favoritesIdsCookieIdentifier,useFavorite}