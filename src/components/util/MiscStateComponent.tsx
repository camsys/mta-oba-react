import React, {createContext, ReactNode, useContext, useEffect, useState} from "react";
import {CardStateObject, FavoritesCookies, RouteInterface, StopInterface, AgencyAndId, primaryDelimiter} from "../../js/updateState/DataModels";
import Cookies from "js-cookie"
import {
    extractRouteInterface,
    extractStopInterface,
    isRouteInterface,
    isStopInterface
} from "../../js/updateState/DataModelsUtils";
import {
    favoritesIdsCookieIdentifier,
    favoritesStorageKey,
    getBrowserStorage,
    loadFavorites,
    oldFavoritesCookieIdentifier,
    saveFavorites
} from "../../js/updateState/favoritesStorage.mjs";
import log from 'loglevel';

const FavoritesCookieStateContext = createContext<{
    favoritesState:FavoritesCookies,
    setFavoritesState: React.Dispatch<React.SetStateAction<FavoritesCookies>>;
}|undefined>(undefined)



const FavoritesCookieStateProvider = ({children} : {children:ReactNode}):JSX.Element =>{
    const [favoritesState,setFavoritesState] = useState<FavoritesCookies>(() => {
        const favorites = readFavorites()
        log.info("got favorites",favorites)
        return favorites
    })

    // Another tab changed favorites: pick them up, so this tab's next save doesn't overwrite them.
    useEffect(() => {
        const onStorage = (e: StorageEvent) => {
            if (e.key === favoritesStorageKey || e.key === null) {
                setFavoritesState(readFavorites())
            }
        }
        window.addEventListener("storage", onStorage)
        return () => window.removeEventListener("storage", onStorage)
    }, [])

    return (<FavoritesCookieStateContext.Provider value={{favoritesState,setFavoritesState}}>
        {children}
    </FavoritesCookieStateContext.Provider>)
}

const storeFavorites = (newFavorites: FavoritesCookies): void => {
    if (!saveFavorites(getBrowserStorage(), newFavorites.favorites)) {
        log.info("could not save favorites")
    }
}

const isValidFavorite = (datum: unknown): boolean => {
    if(!(isStopInterface(datum) || isRouteInterface(datum))){
        log.warn("invalid favorite item, must be either stop or route interface",datum)
        return false}
    return true
}

const readFavorites = (): FavoritesCookies => {
    const favorites: FavoritesCookies = {favorites: [], favoritesIds: []}
    loadFavorites(getBrowserStorage(), Cookies, isValidFavorite).favorites.forEach((fav: StopInterface | RouteInterface) => {
        const datumId = AgencyAndId.get(fav.datumId.agency + primaryDelimiter + fav.datumId.id)
        if (favorites.favoritesIds.includes(datumId)) {return}
        if (isStopInterface(fav)) {
            fav.datumId = fav.id = datumId
        } else {
            fav.datumId = fav.routeId = datumId
        }
        favorites.favorites.push(fav)
        favorites.favoritesIds.push(datumId)
    })
    return favorites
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
        newFavorites.favoritesIds = favoritesState.favoritesIds.filter(id=> id !== targetId)
        storeFavorites(newFavorites)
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
        storeFavorites(newFavorites)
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
            storeFavorites(newFavorites)
            setFavoritesState(newFavorites)
            log.info("updated favorites state",favoritesState)
        }
    }

    return {addFavorite,removeFavorite,isFavorite, reorderFavorite}
}


export {FavoritesCookieStateContext,FavoritesCookieStateProvider,oldFavoritesCookieIdentifier,favoritesIdsCookieIdentifier,useFavorite}